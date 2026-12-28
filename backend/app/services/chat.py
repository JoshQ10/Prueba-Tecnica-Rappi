"""Chatbot: Claude con tool use sobre las mismas funciones de analytics que usa el dashboard.

El modelo no ve el dataset; para cualquier número tiene que llamar a una herramienta, así
las cifras del chat coinciden con las del dashboard.
"""

import json
import logging
from collections.abc import Callable
from datetime import date, datetime
from typing import Any

import anthropic
import pandas as pd

from app.config import Settings
from app.repository import Repository
from app.schemas.chat import ChatRequest, ChatResponse
from app.services import analytics

logger = logging.getLogger(__name__)

FALLBACK_BETA = "server-side-fallback-2026-07-01"
MAX_TOKENS = 16000
TOOL_TIMESERIES_MAX_POINTS = 300
TOOL_LIST_LIMIT = 50

SYSTEM_PROMPT = """Eres el asistente de análisis de disponibilidad de tiendas de Rappi. Respondes \
en español, de forma clara y breve, usando markdown (tablas o viñetas cuando ayuden).

Sobre los datos:
- Una sola serie temporal: `visible_stores`, el número de tiendas visibles (online) en la \
plataforma, muestreado cada 10 segundos.
- Todas las fechas están en hora Colombia (America/Bogota, UTC-5). Las herramientas aceptan \
fechas ISO 8601; si el usuario no da año, es 2026.
- Incidente: periodo en que el valor cae por debajo de (1 - drop_threshold) × la mediana móvil \
de los 30 minutos previos durante al menos min_duration_s (por defecto 50 % y 60 s).
- Gap: dos muestras separadas más de 60 s; es ausencia de monitoreo, no un incidente. Casi \
todas las noches hay un gap de ~00:06 a ~06:11, y justo antes (~00:03) una caída que aparece \
como incidente: menciónalo cuando sea relevante, porque parece un cierre nocturno recurrente.
- Disponibilidad % = 1 - (segundos en incidente / segundos con datos).

Reglas:
- Nunca inventes cifras: obtén cada número con las herramientas. Si no hay datos para lo que \
se pregunta, dilo.
- Empieza con get_data_range si necesitas saber qué fechas existen.
- Formatea números con separador de miles y fechas legibles (p. ej. "10 feb 2026, 15:29").
- Si la pregunta no tiene que ver con estos datos, explica amablemente que sólo puedes \
responder sobre la disponibilidad de tiendas."""

_PERIOD_PROPS = {
    "start": {"type": "string", "description": "Inicio ISO 8601 (opcional)"},
    "end": {"type": "string", "description": "Fin ISO 8601 (opcional)"},
}

TOOLS: list[dict[str, Any]] = [
    {
        "name": "get_data_range",
        "description": "Devuelve la primera y última fecha con datos, número de muestras y el muestreo.",
        "input_schema": {"type": "object", "properties": {}, "additionalProperties": False},
    },
    {
        "name": "get_summary",
        "description": (
            "KPIs de un periodo: último valor, promedio, mínimo y máximo (con su momento), "
            "disponibilidad %, nº de incidentes, tiempo caído, gaps y variación vs periodo anterior."
        ),
        "input_schema": {
            "type": "object",
            "properties": _PERIOD_PROPS,
            "additionalProperties": False,
        },
    },
    {
        "name": "get_timeseries",
        "description": (
            "Serie agregada de tiendas visibles en un periodo. Úsala para tendencias o para "
            "ver el valor en momentos concretos. Devuelve como máximo 300 puntos."
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                **_PERIOD_PROPS,
                "interval": {
                    "type": "string",
                    "enum": list(analytics.INTERVALS),
                    "description": "Opcional; si se omite se elige automáticamente",
                },
                "agg": {"type": "string", "enum": list(analytics.AGGREGATIONS)},
            },
            "additionalProperties": False,
        },
    },
    {
        "name": "get_daily_stats",
        "description": "Tabla por día: promedio, mínimo, máximo, disponibilidad, incidentes, tiempo caído, cobertura.",
        "input_schema": {
            "type": "object",
            "properties": _PERIOD_PROPS,
            "additionalProperties": False,
        },
    },
    {
        "name": "get_hourly_pattern",
        "description": "Promedio de tiendas visibles por día y hora; útil para horas pico o valle.",
        "input_schema": {
            "type": "object",
            "properties": _PERIOD_PROPS,
            "additionalProperties": False,
        },
    },
    {
        "name": "get_incidents",
        "description": "Lista de incidentes (caídas) con inicio, fin, duración, valor mínimo, referencia y % de caída.",
        "input_schema": {
            "type": "object",
            "properties": {
                **_PERIOD_PROPS,
                "drop_threshold": {
                    "type": "number",
                    "description": "Fracción de caída, entre 0 y 1 (default 0.5)",
                },
                "min_duration_s": {"type": "integer", "description": "Duración mínima (default 60)"},
            },
            "additionalProperties": False,
        },
    },
    {
        "name": "get_gaps",
        "description": "Lista de huecos de monitoreo (periodos sin datos) en un periodo.",
        "input_schema": {
            "type": "object",
            "properties": _PERIOD_PROPS,
            "additionalProperties": False,
        },
    },
    {
        "name": "compare_periods",
        "description": "Compara los KPIs de dos periodos (B menos A), p. ej. dos días o dos semanas.",
        "input_schema": {
            "type": "object",
            "properties": {
                "a_start": {"type": "string"},
                "a_end": {"type": "string"},
                "b_start": {"type": "string"},
                "b_end": {"type": "string"},
            },
            "required": ["a_start", "a_end", "b_start", "b_end"],
            "additionalProperties": False,
        },
    },
]


class ChatUnavailableError(RuntimeError):
    """No hay credenciales para el LLM."""


class ChatUpstreamError(RuntimeError):
    """El proveedor del LLM devolvió un error."""


def _json_default(value: Any) -> Any:
    if isinstance(value, pd.Timestamp | datetime | date):
        return value.isoformat()
    raise TypeError(f"No serializable: {type(value)}")


def to_json(value: Any) -> str:
    return json.dumps(value, default=_json_default, ensure_ascii=False)


class ToolExecutor:
    """Ejecuta las herramientas del chatbot y recuerda los datos graficables."""

    def __init__(self, repo: Repository, default_start=None, default_end=None) -> None:
        self.repo = repo
        self.default_start = default_start
        self.default_end = default_end
        self.chart: dict | None = None
        self._handlers: dict[str, Callable[[dict], Any]] = {
            "get_data_range": self._data_range,
            "get_summary": self._summary,
            "get_timeseries": self._timeseries,
            "get_daily_stats": self._daily,
            "get_hourly_pattern": self._hourly,
            "get_incidents": self._incidents,
            "get_gaps": self._gaps,
            "compare_periods": self._compare,
        }

    def run(self, name: str, args: dict) -> str:
        handler = self._handlers.get(name)
        if handler is None:
            raise ValueError(f"Herramienta desconocida: {name}")
        return to_json(handler(args or {}))

    def _period(self, args: dict, start_key: str = "start", end_key: str = "end"):
        return analytics.resolve_period(
            self.repo.df,
            args.get(start_key) or self.default_start,
            args.get(end_key) or self.default_end,
        )

    def _data_range(self, _: dict) -> dict:
        df = self.repo.df
        return {
            "start": df["timestamp"].iloc[0],
            "end": df["timestamp"].iloc[-1],
            "rows": len(df),
            "sampling_seconds": analytics.SAMPLING_SECONDS,
        }

    def _summary(self, args: dict) -> dict:
        return analytics.summary(self.repo.df, self._period(args), self.repo.incidents(), self.repo.gaps())

    def _timeseries(self, args: dict) -> dict:
        result = analytics.timeseries(
            self.repo.df,
            self._period(args),
            args.get("interval"),
            args.get("agg", "mean"),
            max_points=TOOL_TIMESERIES_MAX_POINTS,
        )
        points = result["points"]
        if len(points) > TOOL_TIMESERIES_MAX_POINTS:
            step = -(-len(points) // TOOL_TIMESERIES_MAX_POINTS)
            result["points"] = points[::step]
            result["note"] = f"Submuestreado: 1 de cada {step} puntos"
        self.chart = {
            "type": "line",
            "title": f"Tiendas visibles ({result['agg']}, {result['interval']})",
            "points": [{"x": p["timestamp"].isoformat(), "y": p["value"]} for p in result["points"]],
        }
        return result

    def _daily(self, args: dict) -> list[dict]:
        rows = analytics.daily(self.repo.df, self._period(args), self.repo.incidents())
        self.chart = {
            "type": "bar",
            "title": "Promedio diario de tiendas visibles",
            "points": [{"x": r["date"].isoformat(), "y": r["avg"]} for r in rows],
        }
        return rows

    def _hourly(self, args: dict) -> list[dict]:
        return analytics.hourly_pattern(self.repo.df, self._period(args))

    def _incidents(self, args: dict) -> dict:
        incidents = self.repo.incidents(
            float(args.get("drop_threshold", analytics.DEFAULT_DROP_THRESHOLD)),
            int(args.get("min_duration_s", analytics.DEFAULT_MIN_DURATION_S)),
        )
        found = analytics.incidents_in(incidents, self._period(args))
        return {"total": len(found), "incidents": found[:TOOL_LIST_LIMIT]}

    def _gaps(self, args: dict) -> dict:
        found = analytics.gaps_in(self.repo.gaps(), self._period(args))
        return {"total": len(found), "gaps": found[:TOOL_LIST_LIMIT]}

    def _compare(self, args: dict) -> dict:
        return analytics.compare_periods(
            self.repo.df,
            self._period(args, "a_start", "a_end"),
            self._period(args, "b_start", "b_end"),
            self.repo.incidents(),
            self.repo.gaps(),
        )


class ChatService:
    def __init__(self, client: anthropic.Anthropic, settings: Settings, repo: Repository) -> None:
        self.client = client
        self.settings = settings
        self.repo = repo

    def _create(self, messages: list[dict]):
        kwargs: dict[str, Any] = {
            "model": self.settings.llm_model,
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

    @staticmethod
    def _build_messages(request: ChatRequest) -> list[dict]:
        messages: list[dict] = [{"role": m.role, "content": m.content} for m in request.messages]
        ctx = request.context
        if ctx and (ctx.start or ctx.end):
            note = (
                "[Contexto del dashboard: el usuario tiene filtrado el periodo "
                f"{ctx.start.isoformat() if ctx.start else 'inicio de los datos'} → "
                f"{ctx.end.isoformat() if ctx.end else 'fin de los datos'}. Úsalo cuando diga "
                "'este periodo' o no especifique fechas.]"
            )
            last = messages[-1]
            last["content"] = f"{note}\n\n{last['content']}"
        return messages

    def answer(self, request: ChatRequest) -> ChatResponse:
        if request.messages[-1].role != "user":
            raise ValueError("El último mensaje debe ser del usuario")
        ctx = request.context
        executor = ToolExecutor(
            self.repo,
            ctx.start if ctx else None,
            ctx.end if ctx else None,
        )
        messages = self._build_messages(request)
        tools_used: list[str] = []
        response = None

        for _ in range(self.settings.llm_max_tool_iterations):
            response = self._create(messages)
            if response.stop_reason != "tool_use":
                break
            messages.append({"role": "assistant", "content": response.content})
            results = []
            for block in response.content:
                if block.type != "tool_use":
                    continue
                tools_used.append(block.name)
                try:
                    content, is_error = executor.run(block.name, block.input), False
                except (ValueError, TypeError, KeyError) as exc:
                    content, is_error = f"Error: {exc}", True
                results.append(
                    {
                        "type": "tool_result",
                        "tool_use_id": block.id,
                        "content": content,
                        "is_error": is_error,
                    }
                )
            messages.append({"role": "user", "content": results})

        return ChatResponse(
            answer=self._final_text(response),
            tools_used=list(dict.fromkeys(tools_used)),
            chart=executor.chart,
        )

    @staticmethod
    def _final_text(response) -> str:
        if response is None:
            return "No pude generar una respuesta."
        if response.stop_reason == "refusal":
            return "No puedo ayudar con esa solicitud. Pregúntame sobre la disponibilidad de tiendas."
        text = "\n\n".join(b.text for b in response.content if b.type == "text").strip()
        if response.stop_reason == "tool_use":
            return text or "La pregunta requirió demasiados pasos; intenta hacerla más específica."
        return text or "No pude generar una respuesta."


def build_client(settings: Settings) -> anthropic.Anthropic:
    if not settings.anthropic_api_key:
        raise ChatUnavailableError("El chatbot no está configurado: falta la variable ANTHROPIC_API_KEY")
    return anthropic.Anthropic(api_key=settings.anthropic_api_key)
