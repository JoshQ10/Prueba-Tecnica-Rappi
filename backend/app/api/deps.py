"""Dependencias compartidas por los routers."""

from datetime import datetime
from typing import Annotated

from fastapi import Depends, HTTPException, Query

from app.repository import Repository, get_repository
from app.services import analytics


def get_loaded_repository(repo: Repository = Depends(get_repository)) -> Repository:
    if not repo.loaded:
        raise HTTPException(status_code=503, detail="El dataset no está cargado")
    return repo


StartQuery = Annotated[
    datetime | None,
    Query(description="Inicio del rango (ISO 8601). Sin zona horaria se asume America/Bogota."),
]
EndQuery = Annotated[datetime | None, Query(description="Fin del rango (ISO 8601).")]


def get_incidents(
    drop_threshold: float = Query(
        analytics.DEFAULT_DROP_THRESHOLD,
        gt=0,
        lt=1,
        description="Fracción de caída frente a la mediana móvil de 30 min que define un incidente",
    ),
    min_duration_s: int = Query(
        analytics.DEFAULT_MIN_DURATION_S, ge=10, description="Duración mínima de un incidente, en segundos"
    ),
    repo: Repository = Depends(get_loaded_repository),
) -> list[dict]:
    """Incidentes del dataset completo con los parámetros pedidos (cacheados en el repositorio)."""
    return repo.incidents(drop_threshold, min_duration_s)


def get_period(
    start: StartQuery = None,
    end: EndQuery = None,
    repo: Repository = Depends(get_loaded_repository),
) -> analytics.Period:
    try:
        return analytics.resolve_period(repo.df, start, end)
    except analytics.InvalidRangeError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
