"""Endpoints de datos, métricas, incidentes y gaps."""

from typing import Literal

from fastapi import APIRouter, Depends, Query

from app.api.deps import get_incidents, get_loaded_repository, get_period
from app.repository import Repository
from app.schemas.availability import (
    DailyStats,
    DataRangeResponse,
    Gap,
    HourlyPatternCell,
    Incident,
    SummaryResponse,
    TimeseriesResponse,
)
from app.services import analytics

router = APIRouter()


@router.get(
    "/data/range",
    response_model=DataRangeResponse,
    tags=["data"],
    summary="Rango de fechas disponible",
    description="Primera y última muestra del dataset; úsalo para limitar los filtros de fecha.",
)
def data_range(repo: Repository = Depends(get_loaded_repository)):
    df = repo.df
    return {
        "start": df["timestamp"].iloc[0],
        "end": df["timestamp"].iloc[-1],
        "rows": len(df),
        "sampling_seconds": analytics.SAMPLING_SECONDS,
    }


@router.get(
    "/metrics/summary",
    response_model=SummaryResponse,
    tags=["metrics"],
    summary="KPIs del periodo",
    description=(
        "Último valor, promedio, pico, mínimo, disponibilidad %, incidentes, tiempo caído, "
        "huecos de datos y variación frente al periodo anterior de igual duración. "
        "`drop_threshold` y `min_duration_s` definen qué cuenta como incidente (como en `/incidents`)."
    ),
)
def metrics_summary(
    period: analytics.Period = Depends(get_period),
    incidents: list[dict] = Depends(get_incidents),
    repo: Repository = Depends(get_loaded_repository),
):
    return analytics.summary(repo.df, period, incidents, repo.gaps())


@router.get(
    "/metrics/timeseries",
    response_model=TimeseriesResponse,
    tags=["metrics"],
    summary="Serie temporal agregada",
    description=(
        "Serie de tiendas visibles re-muestreada al intervalo pedido. Si se omite `interval` se "
        "elige el menor que devuelva como máximo 2000 puntos. Los intervalos sin datos traen "
        "`value: null`."
    ),
)
def metrics_timeseries(
    interval: Literal["1min", "5min", "15min", "1h", "1d"] | None = Query(None),
    agg: Literal["mean", "min", "max"] = Query("mean"),
    period: analytics.Period = Depends(get_period),
    repo: Repository = Depends(get_loaded_repository),
):
    return analytics.timeseries(repo.df, period, interval, agg)


@router.get(
    "/metrics/daily",
    response_model=list[DailyStats],
    tags=["metrics"],
    summary="Estadísticas por día",
    description=(
        "Promedio, mínimo, máximo, disponibilidad, incidentes, tiempo caído y cobertura por día. "
        "`drop_threshold` y `min_duration_s` definen qué cuenta como incidente (como en `/incidents`)."
    ),
)
def metrics_daily(
    period: analytics.Period = Depends(get_period),
    incidents: list[dict] = Depends(get_incidents),
    repo: Repository = Depends(get_loaded_repository),
):
    return analytics.daily(repo.df, period, incidents)


@router.get(
    "/metrics/hourly-pattern",
    response_model=list[HourlyPatternCell],
    tags=["metrics"],
    summary="Heatmap día × hora",
    description="Promedio de tiendas visibles por cada combinación de día y hora (hora Colombia).",
)
def metrics_hourly_pattern(
    period: analytics.Period = Depends(get_period),
    repo: Repository = Depends(get_loaded_repository),
):
    return analytics.hourly_pattern(repo.df, period)


@router.get(
    "/incidents",
    response_model=list[Incident],
    tags=["incidents"],
    summary="Incidentes (caídas)",
    description=(
        "Periodos en que las tiendas visibles caen por debajo de `(1 - drop_threshold)` × la "
        "mediana móvil de los 30 min previos durante al menos `min_duration_s` segundos. "
        "Ordenados por inicio."
    ),
)
def list_incidents(
    limit: int = Query(100, ge=1, le=1000),
    period: analytics.Period = Depends(get_period),
    incidents: list[dict] = Depends(get_incidents),
):
    return analytics.incidents_in(incidents, period)[:limit]


@router.get(
    "/gaps",
    response_model=list[Gap],
    tags=["incidents"],
    summary="Huecos de datos",
    description="Periodos sin monitoreo (muestras separadas más de 60 s). No cuentan como incidentes.",
)
def list_gaps(
    period: analytics.Period = Depends(get_period),
    repo: Repository = Depends(get_loaded_repository),
):
    return analytics.gaps_in(repo.gaps(), period)
