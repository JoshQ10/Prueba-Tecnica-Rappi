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


def get_period(
    start: StartQuery = None,
    end: EndQuery = None,
    repo: Repository = Depends(get_loaded_repository),
) -> analytics.Period:
    try:
        return analytics.resolve_period(repo.df, start, end)
    except analytics.InvalidRangeError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
