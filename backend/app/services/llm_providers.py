"""Adaptadores de LLM para el chatbot: Grok (xAI, por defecto) y Claude (Anthropic).

Todos comparten el prompt, las definiciones de herramientas (``chat.TOOLS``) y su ejecución
(``ToolExecutor``); sólo cambia el formato de los mensajes y del bucle de tool use.
"""

import logging
from dataclasses import dataclass, field
from typing import Any, Protocol

import anthropic
import openai

from app.config import Settings
from app.services.chat import (
    NO_ANSWER,
    SYSTEM_PROMPT,
    TOO_MANY_STEPS,
    TOOLS,
    ChatUnavailableError,
    ChatUpstreamError,
    ToolExecutor,
    execute_tool,
)

logger = logging.getLogger(__name__)

FALLBACK_BETA = "server-side-fallback-2026-07-01"
MAX_TOKENS = 16000

# Grok acepta low | medium | high | xhigh; "max" no existe allí.
GROK_EFFORTS = {"low": "low", "medium": "medium", "high": "high", "xhigh": "xhigh", "max": "xhigh"}

# Mismas herramientas en el formato plano del Responses API.
GROK_TOOLS: list[dict[str, Any]] = [
    {
        "type": "function",
        "name": tool["name"],
        "description": tool["description"],
        "parameters": tool["input_schema"],
    }
    for tool in TOOLS
]


@dataclass
class ProviderResult:
    text: str
    tools_used: list[str] = field(default_factory=list)


class LLMProvider(Protocol):
    name: str

    def run(self, messages: list[dict], executor: ToolExecutor, max_iterations: int) -> ProviderResult: ...


class AnthropicProvider:
    """Claude con tool use (Messages API, endpoint beta para habilitar el fallback del servidor)."""

    name = "anthropic"

    def __init__(self, client: anthropic.Anthropic, settings: Settings) -> None:
        self.client = client
        self.settings = settings

    def _create(self, messages: list[dict]):
        kwargs: dict[str, Any] = {
            "model": self.settings.resolved_model(),
            "max_tokens": MAX_TOKENS,
            "system": SYSTEM_PROMPT,
            "tools": TOOLS,
            "messages": messages,
            "output_config": {"effort": self.settings.llm_effort},
        }
        if self.settings.llm_fallbacks:
            kwargs["betas"] = [FALLBACK_BETA]
            kwargs["fallbacks"] = "default"
        try:
            return self.client.beta.messages.create(**kwargs)
        except anthropic.APIConnectionError as exc:
            raise ChatUpstreamError("No se pudo conectar con el proveedor del LLM") from exc
        except anthropic.APIStatusError as exc:
            logger.warning("Error del LLM (%s): %s", exc.status_code, exc.message)
            raise ChatUpstreamError(f"El proveedor del LLM respondió {exc.status_code}") from exc

    def run(self, messages: list[dict], executor: ToolExecutor, max_iterations: int) -> ProviderResult:
        tools_used: list[str] = []
        response = None
        for _ in range(max_iterations):
            response = self._create(messages)
            if response.stop_reason != "tool_use":
                break
            messages.append({"role": "assistant", "content": response.content})
            results = []
            for block in response.content:
                if block.type != "tool_use":
                    continue
                tools_used.append(block.name)
                content, is_error = execute_tool(executor, block.name, block.input)
                results.append(
                    {"type": "tool_result", "tool_use_id": block.id, "content": content, "is_error": is_error}
                )
            messages.append({"role": "user", "content": results})
        return ProviderResult(self._final_text(response), tools_used)

    @staticmethod
    def _final_text(response) -> str:
        if response is None:
            return NO_ANSWER
        if response.stop_reason == "refusal":
            return "No puedo ayudar con esa solicitud. Pregúntame sobre la disponibilidad de tiendas."
        text = "\n\n".join(b.text for b in response.content if b.type == "text").strip()
        if response.stop_reason == "tool_use":
            return text or TOO_MANY_STEPS
        return text or NO_ANSWER


class GrokProvider:
    """Grok (xAI) con function calling sobre el Responses API, usando el SDK de OpenAI.

    El historial se reenvía completo en cada vuelta (sin ``previous_response_id``), incluidos
    los items de razonamiento que devuelve el modelo, que la documentación pide pasar intactos.
    """

    name = "grok"

    def __init__(self, client: openai.OpenAI, settings: Settings) -> None:
        self.client = client
        self.settings = settings

    def _create(self, input_items: list):
        try:
            return self.client.responses.create(
                model=self.settings.resolved_model(),
                instructions=SYSTEM_PROMPT,
                input=input_items,
                tools=GROK_TOOLS,
                reasoning={"effort": GROK_EFFORTS.get(self.settings.llm_effort, "medium")},
            )
        except openai.AuthenticationError as exc:
            raise ChatUpstreamError("Grok rechazó la credencial (401): revisa GROK_API_KEY") from exc
        except openai.PermissionDeniedError as exc:
            raise ChatUpstreamError(
                "Grok denegó el acceso (403): la cuenta puede no tener créditos o permisos para el modelo"
            ) from exc
        except openai.RateLimitError as exc:
            raise ChatUpstreamError(
                "Grok rechazó la petición por límite de uso o falta de créditos (429); intenta más tarde"
            ) from exc
        except openai.APIStatusError as exc:
            logger.warning("Error de Grok (%s): %s", exc.status_code, exc.message)
            raise ChatUpstreamError(f"Grok respondió {exc.status_code}: {exc.message}") from exc
        except openai.APIConnectionError as exc:
            raise ChatUpstreamError("No se pudo conectar con Grok; revisa GROK_BASE_URL y la red") from exc
        except openai.APIError as exc:
            raise ChatUpstreamError(f"Error de Grok: {exc.message}") from exc

    @staticmethod
    def _as_input(item: Any) -> Any:
        """Convierte un item de salida en item de entrada para la siguiente vuelta."""
        if hasattr(item, "model_dump"):
            return item.model_dump(exclude_none=True)
        return dict(vars(item)) if hasattr(item, "__dict__") else item

    def run(self, messages: list[dict], executor: ToolExecutor, max_iterations: int) -> ProviderResult:
        input_items: list = list(messages)
        tools_used: list[str] = []
        response = None
        pending_calls = False
        for _ in range(max_iterations):
            response = self._create(input_items)
            calls = [item for item in response.output if item.type == "function_call"]
            pending_calls = bool(calls)
            if not calls:
                break
            input_items.extend(self._as_input(item) for item in response.output)
            for call in calls:
                tools_used.append(call.name)
                content, _ = execute_tool(executor, call.name, call.arguments)
                input_items.append({"type": "function_call_output", "call_id": call.call_id, "output": content})

        if response is None:
            return ProviderResult(NO_ANSWER, tools_used)
        text = (getattr(response, "output_text", "") or "").strip()
        if pending_calls:
            return ProviderResult(text or TOO_MANY_STEPS, tools_used)
        return ProviderResult(text or NO_ANSWER, tools_used)


def build_provider(settings: Settings) -> LLMProvider:
    """Construye el adaptador del proveedor activo; falla con el nombre de la variable que falta."""
    if settings.llm_provider == "anthropic":
        if not settings.anthropic_api_key:
            raise ChatUnavailableError("El chatbot no está configurado: falta la variable ANTHROPIC_API_KEY")
        return AnthropicProvider(anthropic.Anthropic(api_key=settings.anthropic_api_key), settings)
    if not settings.grok_api_key:
        raise ChatUnavailableError("El chatbot no está configurado: falta la variable GROK_API_KEY")
    return GrokProvider(openai.OpenAI(api_key=settings.grok_api_key, base_url=settings.grok_base_url), settings)
