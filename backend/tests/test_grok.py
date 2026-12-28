"""Pruebas del chatbot con Grok (cliente de OpenAI simulado) y de la selección de proveedor."""

import json
from types import SimpleNamespace

import httpx
import openai
import pytest

from app.api.v1.chat import get_chat_service
from app.config import Settings, get_settings
from app.main import app
from app.services.chat import ChatService, ChatUnavailableError, ToolExecutor
from app.services.llm_providers import (
    GROK_TOOLS,
    TOOLS,
    AnthropicProvider,
    GrokProvider,
    build_provider,
    provider_error_detail,
)

API = "/api/v1"
REQUEST = httpx.Request("POST", "https://api.grok.com/v1/responses")


def function_call(name, args, call_id="call_1"):
    return SimpleNamespace(type="function_call", name=name, arguments=json.dumps(args), call_id=call_id)


def reasoning_item():
    return SimpleNamespace(type="reasoning", id="rs_1", encrypted_content="opaque")


def response(output, output_text=""):
    return SimpleNamespace(output=output, output_text=output_text)


def fake_client(responses=None, error=None):
    """Cliente con la forma de openai.OpenAI: client.responses.create(**kwargs)."""
    calls: list[dict] = []
    queue = list(responses or [])

    def create(**kwargs):
        calls.append(json.loads(json.dumps(kwargs, default=lambda o: o.__dict__)))
        if error:
            raise error
        return queue.pop(0)

    return SimpleNamespace(responses=SimpleNamespace(create=create), calls=calls)


@pytest.fixture
def grok_settings() -> Settings:
    return Settings(llm_provider="grok", grok_api_key="grok-test-key", _env_file=None)


@pytest.fixture
def use_grok(client, repo, grok_settings):
    def install(fake):
        app.dependency_overrides[get_chat_service] = lambda: ChatService(
            GrokProvider(fake, grok_settings), grok_settings, repo
        )
        return fake

    return install


def ask(client, content="¿Hubo caídas?"):
    return client.post(f"{API}/chat", json={"messages": [{"role": "user", "content": content}]})


def test_grok_tools_mirror_anthropic_tools():
    assert [t["name"] for t in GROK_TOOLS] == [t["name"] for t in TOOLS]
    for tool in GROK_TOOLS:
        assert set(tool) == {"type", "name", "description", "parameters"}
        assert tool["type"] == "function"
        assert tool["parameters"]["type"] == "object"


def test_grok_simple_answer(client, use_grok):
    fake = use_grok(fake_client([response([], "¡Hola! Pregúntame por la disponibilidad.")]))
    body = ask(client, "hola").json()

    assert body == {"answer": "¡Hola! Pregúntame por la disponibilidad.", "tools_used": [], "chart": None}
    call = fake.calls[0]
    assert call["model"] == "grok-4.7"
    assert call["reasoning"] == {"effort": "medium"}
    assert call["tools"] == GROK_TOOLS
    assert "Rappi" in call["instructions"]
    assert call["input"] == [{"role": "user", "content": "hola"}]
    assert "fallbacks" not in call and "logprobs" not in call


def test_grok_runs_tools_and_returns_chart(client, use_grok):
    fake = use_grok(
        fake_client(
            [
                response(
                    [
                        reasoning_item(),
                        function_call("get_incidents", {}, "c1"),
                        function_call("get_timeseries", {"interval": "15min"}, "c2"),
                    ]
                ),
                response([], "Hubo **1 incidente** de 2 minutos."),
            ]
        )
    )
    body = ask(client).json()

    assert body["answer"] == "Hubo **1 incidente** de 2 minutos."
    assert body["tools_used"] == ["get_incidents", "get_timeseries"]
    assert body["chart"]["type"] == "line"
    assert len(body["chart"]["points"]) == 8

    second_input = fake.calls[1]["input"]
    # Se reenvía el historial completo, con el item de razonamiento intacto
    assert second_input[0] == {"role": "user", "content": "¿Hubo caídas?"}
    assert second_input[1] == {"type": "reasoning", "id": "rs_1", "encrypted_content": "opaque"}
    outputs = [i for i in second_input if i.get("type") == "function_call_output"]
    assert [o["call_id"] for o in outputs] == ["c1", "c2"]
    incidents = json.loads(outputs[0]["output"])
    assert incidents["total"] == 1
    assert incidents["incidents"][0]["drop_pct"] == 90.0


def test_grok_tool_errors_go_back_to_model(client, use_grok):
    bad_json = SimpleNamespace(type="function_call", name="get_summary", arguments="{no-json", call_id="c1")
    bad_range = function_call("get_summary", {"start": "2026-02-02", "end": "2026-02-01"}, "c2")
    fake = use_grok(fake_client([response([bad_json, bad_range]), response([], "No pude consultar ese rango.")]))
    body = ask(client).json()

    outputs = [i for i in fake.calls[1]["input"] if i.get("type") == "function_call_output"]
    assert all(o["output"].startswith("Error:") for o in outputs)
    assert body["answer"] == "No pude consultar ese rango."


def test_grok_stops_after_max_iterations(client, use_grok, grok_settings):
    grok_settings.llm_max_tool_iterations = 2
    loop = [response([function_call("get_data_range", {}, f"c{i}")]) for i in range(2)]
    use_grok(fake_client(loop))
    body = ask(client).json()
    assert "demasiados pasos" in body["answer"]
    assert body["tools_used"] == ["get_data_range"]


def test_grok_empty_answer(client, use_grok):
    use_grok(fake_client([response([], "")]))
    assert ask(client).json()["answer"] == "No pude generar una respuesta."


def test_grok_effort_mapping(repo):
    settings = Settings(llm_provider="grok", grok_api_key="k", llm_effort="max", _env_file=None)
    fake = fake_client([response([], "ok")])
    GrokProvider(fake, settings).run([{"role": "user", "content": "x"}], ToolExecutor(repo), 1)
    assert fake.calls[0]["reasoning"] == {"effort": "xhigh"}


def test_grok_respects_llm_model(repo):
    settings = Settings(llm_provider="grok", grok_api_key="k", llm_model="grok-4.6", _env_file=None)
    fake = fake_client([response([], "ok")])
    GrokProvider(fake, settings).run([{"role": "user", "content": "x"}], ToolExecutor(repo), 1)
    assert fake.calls[0]["model"] == "grok-4.6"


def test_grok_zero_iterations(repo, grok_settings):
    result = GrokProvider(fake_client([]), grok_settings).run([], ToolExecutor(repo), 0)
    assert result.text == "No pude generar una respuesta."


def _status_error(cls, status):
    return cls("boom", response=httpx.Response(status, request=REQUEST), body=None)


@pytest.mark.parametrize(
    "error,fragment",
    [
        (_status_error(openai.AuthenticationError, 401), "GROK_API_KEY"),
        (_status_error(openai.PermissionDeniedError, 403), "créditos"),
        (_status_error(openai.RateLimitError, 429), "límite de uso"),
        (_status_error(openai.InternalServerError, 500), "500"),
        (openai.APIConnectionError(request=REQUEST), "GROK_BASE_URL"),
        (openai.APIError("respuesta inválida", request=REQUEST, body=None), "respuesta inválida"),
    ],
)
def test_grok_upstream_errors_return_502(client, use_grok, error, fragment):
    use_grok(fake_client(error=error))
    response_ = ask(client)
    assert response_.status_code == 502
    assert fragment in response_.json()["detail"]


# ---------------------------------------------------------------------------
# Selección de proveedor y configuración
# ---------------------------------------------------------------------------


def test_grok_is_default_provider():
    settings = Settings(_env_file=None)
    assert settings.llm_provider == "grok"
    assert settings.grok_base_url == "https://api.grok.com/v1"
    assert settings.resolved_model() == "grok-4.7"


def test_default_model_per_provider():
    assert Settings(llm_provider="anthropic", _env_file=None).resolved_model() == "claude-opus-5-6"
    assert Settings(llm_model="", _env_file=None).resolved_model() == "grok-4.7"


def test_build_provider_grok():
    provider = build_provider(Settings(grok_api_key="k", grok_base_url="https://api.x.ai/v1", _env_file=None))
    assert isinstance(provider, GrokProvider)
    assert str(provider.client.base_url).rstrip("/") == "https://api.x.ai/v1"


def test_build_provider_anthropic():
    provider = build_provider(Settings(llm_provider="anthropic", anthropic_api_key="k", _env_file=None))
    assert isinstance(provider, AnthropicProvider)


@pytest.mark.parametrize(
    "settings,variable",
    [
        (Settings(llm_provider="grok", anthropic_api_key="k", _env_file=None), "GROK_API_KEY"),
        (Settings(llm_provider="anthropic", grok_api_key="k", _env_file=None), "ANTHROPIC_API_KEY"),
    ],
)
def test_build_provider_requires_key_of_active_provider(settings, variable):
    with pytest.raises(ChatUnavailableError, match=variable):
        build_provider(settings)


def test_chat_without_grok_key_returns_503(client):
    app.dependency_overrides[get_settings] = lambda: Settings(llm_provider="grok", _env_file=None)
    response_ = ask(client)
    assert response_.status_code == 503
    assert "GROK_API_KEY" in response_.json()["detail"]


def test_chat_endpoint_builds_grok_provider(client, repo, monkeypatch):
    # Sin overrides de get_chat_service: el endpoint arma el proveedor desde la configuración
    captured = {}

    def fake_build(settings):
        captured["provider"] = settings.llm_provider
        return GrokProvider(fake_client([response([], "ok")]), settings)

    monkeypatch.setattr("app.api.v1.chat.build_provider", fake_build)
    app.dependency_overrides[get_settings] = lambda: Settings(grok_api_key="k", _env_file=None)
    assert ask(client).json()["answer"] == "ok"
    assert captured["provider"] == "grok"


def _xai_400(body):
    return openai.BadRequestError("Error code: 400", response=httpx.Response(400, request=REQUEST), body=body)


def test_grok_incorrect_key_400_is_reported_as_credential_error(client, use_grok, caplog):
    body = {"code": "invalid-argument", "error": "Incorrect API key provided: xa***cd. Obtain one at console.x.ai."}
    use_grok(fake_client(error=_xai_400(body)))
    response_ = ask(client)

    assert response_.status_code == 502
    assert response_.json()["detail"] == "Grok rechazó la credencial: revisa GROK_API_KEY"
    assert "400" in caplog.text and "Incorrect API key" in caplog.text


def test_grok_invalid_argument_mentioning_key_is_credential_error(client, use_grok):
    body = {"code": "invalid-argument", "error": "The API key is malformed"}
    use_grok(fake_client(error=_xai_400(body)))
    assert ask(client).json()["detail"] == "Grok rechazó la credencial: revisa GROK_API_KEY"


def test_grok_other_400_includes_provider_message(client, use_grok, caplog):
    body = {"code": "invalid-argument", "error": "Model grok-9 does not exist"}
    use_grok(fake_client(error=_xai_400(body)))
    response_ = ask(client)

    assert response_.status_code == 502
    assert response_.json()["detail"] == "Grok respondió 400: Model grok-9 does not exist"
    assert "Model grok-9 does not exist" in caplog.text


@pytest.mark.parametrize(
    "body,expected",
    [
        ({"error": {"message": "openai style", "code": "bad"}}, ("openai style", "bad")),
        ({"message": "plain message"}, ("plain message", None)),
        ("raw text body", ("raw text body", None)),
        (None, ("Error code: 400", None)),
        ({"error": "leak xai-AbCdEf123456 here"}, ("leak *** here", None)),
    ],
)
def test_provider_error_detail_shapes(body, expected):
    assert provider_error_detail(_xai_400(body)) == expected


def test_provider_error_detail_truncates():
    detail, _ = provider_error_detail(_xai_400({"error": "x" * 1000}))
    assert len(detail) == 300
    assert detail.endswith("…")
