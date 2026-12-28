"""Punto de entrada de la API. Swagger en /docs, ReDoc en /redoc."""

import logging
from contextlib import asynccontextmanager

from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1 import availability, chat, health
from app.config import get_settings
from app.repository import repository

logger = logging.getLogger(__name__)

DESCRIPTION = """
API de disponibilidad histórica de tiendas Rappi.

La serie `visible_stores` (tiendas visibles, muestreo cada 10 s, hora Colombia) alimenta un
dashboard y un chatbot. Definiciones de **incidente**, **gap** y **disponibilidad** en
`docs/ARQUITECTURA.md`. Todos los filtros `start`/`end` aceptan ISO 8601.
"""

TAGS = [
    {"name": "health", "description": "Estado del servicio"},
    {"name": "data", "description": "Metadatos del dataset"},
    {"name": "metrics", "description": "KPIs, series y agregados para el dashboard"},
    {"name": "incidents", "description": "Caídas detectadas y huecos de monitoreo"},
    {"name": "chat", "description": "Chatbot conversacional sobre los mismos datos"},
]


@asynccontextmanager
async def lifespan(_: FastAPI):
    path = get_settings().resolved_data_path()
    if not repository.loaded:
        try:
            repository.load(path)
            logger.info("Dataset cargado: %s filas desde %s", len(repository.df), path)
        except FileNotFoundError:
            logger.error("No se encontró el dataset en %s", path)
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title=settings.app_name,
        version="1.0.0",
        description=DESCRIPTION,
        openapi_tags=TAGS,
        lifespan=lifespan,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins_list,
        allow_origin_regex=settings.cors_origin_regex,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["*"],
    )

    api = APIRouter(prefix="/api/v1")
    api.include_router(health.router)
    api.include_router(availability.router)
    api.include_router(chat.router)
    app.include_router(api)

    @app.get("/", include_in_schema=False)
    def root():
        return {"name": settings.app_name, "docs": "/docs", "health": "/api/v1/health"}

    return app


app = create_app()
