from fastapi import APIRouter, Depends, HTTPException

from app.api.deps import get_loaded_repository
from app.config import Settings, get_settings
from app.repository import Repository
from app.schemas.chat import ChatRequest, ChatResponse
from app.services import analytics
from app.services.chat import ChatService, ChatUnavailableError, ChatUpstreamError
from app.services.llm_providers import build_provider

router = APIRouter()


def get_chat_service(
    settings: Settings = Depends(get_settings),
    repo: Repository = Depends(get_loaded_repository),
) -> ChatService:
    try:
        provider = build_provider(settings)
    except ChatUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    return ChatService(provider, settings, repo)


@router.post(
    "/chat",
    response_model=ChatResponse,
    tags=["chat"],
    summary="Preguntar al chatbot",
    description=(
        "Chat sin estado: envía el historial completo en `messages` y, opcionalmente, los "
        "filtros del dashboard en `context`. El modelo responde usando herramientas que llaman "
        "a las mismas funciones de los endpoints de métricas. Si llamó a `get_timeseries` o "
        "`get_daily_stats`, `chart` trae los datos para un mini-gráfico. Usa Grok (xAI) por "
        "defecto o Claude según `LLM_PROVIDER`. Responde 503 si falta la key del proveedor activo "
        "(`GROK_API_KEY` o `ANTHROPIC_API_KEY`) y 502 si el proveedor falla."
    ),
    responses={
        503: {"description": "Chat no configurado o dataset no cargado"},
        502: {"description": "Error del proveedor del LLM"},
    },
)
def chat(request: ChatRequest, service: ChatService = Depends(get_chat_service)):
    try:
        return service.answer(request)
    except analytics.InvalidRangeError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except ChatUpstreamError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
