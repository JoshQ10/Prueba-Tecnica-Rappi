"""Pruebas del chatbot con el cliente de Anthropic simulado (sin red ni API key real)."""

import json
from types import SimpleNamespace

import anthropic
import httpx
import pytest

from app.api.v1.chat import get_chat_service
from app.config import Settings, get_settings
from app.main import app
from app.schemas.chat import ChatRequest
from app.services import chat as chat_service
from app.services.chat import ChatService, ToolExecutor

API = "/api/v1"


def text(value):
    return SimpleNamespace(type="text", text=value)


def tool_use(name, args, id_="tool_1"):
    return SimpleNamespace(type="tool_use", id=id_, name=name, input=args)


def message(content, stop_reason="end_turn"):
    return SimpleNamespace(content=content, stop_reason=stop_reason)


class FakeClient:
    """Imita client.beta.messages.create devolviendo respuestas en orden."""

    def __init__(self, responses=None, error=None):
        self.responses = list(responses or [])
        self.error = error
        self.calls: list[dict] = []
        self.beta = SimpleNamespace(messages=SimpleNamespace(create=self._create))

    def _create(self, **kwargs):
        self.calls.append(json.loads(json.dumps(kwargs, default=lambda o: o.__dict__)))
        if self.error:
            raise self.error
        return self.responses.pop(0)


@pytest.fixture
def use_fake(client, repo, settings):
    def install(fake: FakeClient):
        app.dependency_overrides[get_chat_service] = lambda: ChatService(fake, settings, repo)
        return fake

    return install


def ask(client, content="¿Cómo va la disponibilidad?", **extra):
    return client.post(f"{API}/chat", json={"messages": [{"role": "user", "content": content}], **extra})


def test_chat_without_api_key_returns_503(client):
    app.dependency_overrides[get_settings] = lambda: Settings(anthropic_api_key=None, _env_file=None)
    response = ask(client)
    assert response.status_code == 503
    assert "ANTHROPIC_API_KEY" in response.json()["detail"]


def test_chat_rejects_empty_messages(client):
    response = client.post(f"{API}/chat", json={"messages": []})
    assert response.status_code == 422


def test_chat_simple_answer(client, use_fake, settings):
    fake = use_fake(FakeClient([message([text("¡Hola! Pregúntame por la disponibilidad.")])]))
    body = ask(client, "hola").json()

    assert body == {"answer": "¡Hola! Pregúntame por la disponibilidad.", "tools_used": [], "chart": None}
    call = fake.calls[0]
    assert call["model"] == settings.llm_model
    assert call["output_config"] == {"effort": "medium"}
    assert call["fallbacks"] == "default"
    assert call["betas"] == [chat_service.FALLBACK_BETA]
    assert {t["name"] for t in call["tools"]} >= {"get_summary", "get_incidents"}


def test_chat_runs_tools_and_returns_chart(client, use_fake):
    fake = use_fake(
        FakeClient(
            [
                message(
                    [
                        text("Consulto los datos."),
                        tool_use("get_incidents", {}, "t1"),
                        tool_use("get_timeseries", {"interval": "15min"}, "t2"),
                    ],
                    stop_reason="tool_use",
                ),
                message([text("Hubo **1 incidente** de 2 minutos.")]),
            ]
        )
    )
    body = ask(client, "¿Hubo caídas?").json()

    assert body["answer"] == "Hubo **1 incidente** de 2 minutos."
    assert body["tools_used"] == ["get_incidents", "get_timeseries"]
    assert body["chart"]["type"] == "line"
    assert len(body["chart"]["points"]) == 8

    # El segundo request lleva los resultados de ambas herramientas en un solo mensaje
    results = fake.calls[1]["messages"][-1]["content"]
    assert [r["tool_use_id"] for r in results] == ["t1", "t2"]
    incidents = json.loads(results[0]["content"])
    assert incidents["total"] == 1
    assert incidents["incidents"][0]["drop_pct"] == 90.0


def test_chat_tool_error_is_reported_to_model(client, use_fake):
    fake = use_fake(
        FakeClient(
            [
                message(
                    [tool_use("get_summary", {"start": "2026-02-02", "end": "2026-02-01"})],
                    stop_reason="tool_use",
                ),
                message([text("El rango no es válido.")]),
            ]
        )
    )
    body = ask(client).json()
    result = fake.calls[1]["messages"][-1]["content"][0]
    assert result["is_error"] is True
    assert body["answer"] == "El rango no es válido."


def test_chat_context_is_used_as_default_period(client, use_fake):
    fake = use_fake(
        FakeClient(
            [
                message([tool_use("get_summary", {})], stop_reason="tool_use"),
                message([text("Listo.")]),
            ]
        )
    )
    ask(
        client,
        context={"start": "2026-02-01T09:30:00-05:00", "end": "2026-02-01T09:59:50-05:00"},
    )
    first_user = fake.calls[0]["messages"][0]["content"]
    assert "Contexto del dashboard" in first_user
    summary = json.loads(fake.calls[1]["messages"][-1]["content"][0]["content"])
    assert summary["min"] == 1200


def test_chat_stops_after_max_iterations(client, use_fake, settings):
    settings.llm_max_tool_iterations = 2
    loop = [message([tool_use("get_data_range", {}, f"t{i}")], stop_reason="tool_use") for i in range(2)]
    use_fake(FakeClient(loop))
    body = ask(client).json()
    assert "demasiados pasos" in body["answer"]
    assert body["tools_used"] == ["get_data_range"]


def test_chat_refusal(client, use_fake):
    use_fake(FakeClient([message([], stop_reason="refusal")]))
    assert "No puedo ayudar" in ask(client).json()["answer"]


def test_chat_empty_answer(client, use_fake):
    use_fake(FakeClient([message([])]))
    assert ask(client).json()["answer"] == "No pude generar una respuesta."


def test_chat_last_message_must_be_user(client, use_fake):
    use_fake(FakeClient([]))
    response = client.post(
        f"{API}/chat",
        json={"messages": [{"role": "user", "content": "a"}, {"role": "assistant", "content": "b"}]},
    )
    assert response.status_code == 422


def test_chat_upstream_status_error_returns_502(client, use_fake):
    request = httpx.Request("POST", "https://api.anthropic.com/v1/messages")
    error = anthropic.APIStatusError("boom", response=httpx.Response(529, request=request), body=None)
    use_fake(FakeClient(error=error))
    response = ask(client)
    assert response.status_code == 502
    assert "529" in response.json()["detail"]


def test_chat_connection_error_returns_502(client, use_fake):
    request = httpx.Request("POST", "https://api.anthropic.com/v1/messages")
    use_fake(FakeClient(error=anthropic.APIConnectionError(request=request)))
    assert ask(client).status_code == 502


def test_build_messages_without_context():
    request = ChatRequest(messages=[{"role": "user", "content": "hola"}])
    assert ChatService._build_messages(request) == [{"role": "user", "content": "hola"}]


def test_build_client_requires_key():
    with pytest.raises(chat_service.ChatUnavailableError):
        chat_service.build_client(Settings(anthropic_api_key=None, _env_file=None))
    assert chat_service.build_client(Settings(anthropic_api_key="k", _env_file=None))


@pytest.mark.parametrize(
    "name,args",
    [
        ("get_data_range", {}),
        ("get_daily_stats", {}),
        ("get_hourly_pattern", {}),
        ("get_gaps", {}),
        (
            "compare_periods",
            {
                "a_start": "2026-02-01T08:00",
                "a_end": "2026-02-01T08:59:50",
                "b_start": "2026-02-01T09:30",
                "b_end": "2026-02-01T09:59:50",
            },
        ),
    ],
)
def test_tool_executor_tools(repo, name, args):
    executor = ToolExecutor(repo)
    assert json.loads(executor.run(name, args))


def test_tool_executor_daily_sets_bar_chart(repo):
    executor = ToolExecutor(repo)
    executor.run("get_daily_stats", {})
    assert executor.chart["type"] == "bar"
    assert executor.chart["points"] == [{"x": "2026-02-01", "y": 1038.18}]


def test_tool_executor_subsamples_long_series(repo):
    executor = ToolExecutor(repo)
    result = json.loads(executor.run("get_timeseries", {"interval": "1min"}))
    assert len(result["points"]) == 120  # < 300, sin submuestreo
    assert "note" not in result


def test_tool_executor_unknown_tool(repo):
    with pytest.raises(ValueError):
        ToolExecutor(repo).run("drop_table", {})
