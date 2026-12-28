"""Modelos de respuesta de la API (contrato en docs/ARQUITECTURA.md, sección 4)."""

from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

TS_EXAMPLE = "2026-02-01T06:11:20-05:00"


class HealthResponse(BaseModel):
    status: Literal["ok", "degraded"] = Field(examples=["ok"])
    dataset_loaded: bool
    rows: int = Field(examples=[67141])


class DataRangeResponse(BaseModel):
    start: datetime = Field(examples=[TS_EXAMPLE])
    end: datetime = Field(examples=["2026-02-11T15:00:00-05:00"])
    rows: int = Field(examples=[67141])
    sampling_seconds: int = Field(examples=[10])


class SummaryResponse(BaseModel):
    start: datetime
    end: datetime
    samples: int = Field(description="Número de muestras en el rango")
    last_value: int | None = Field(description="Último valor de tiendas visibles en el rango")
    avg: float | None
    min: int | None
    max: int | None
    min_at: datetime | None
    max_at: datetime | None
    availability_pct: float | None = Field(description="1 - (segundos en incidente / segundos con datos), en %")
    incidents_count: int
    total_downtime_s: int
    gaps_count: int
    total_gap_s: int
    change_pct_vs_previous_period: float | None = Field(
        description="Variación % del promedio frente al periodo anterior de igual duración"
    )

    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "start": TS_EXAMPLE,
                "end": "2026-02-11T15:00:00-05:00",
                "samples": 67141,
                "last_value": 5630566,
                "avg": 3208766.74,
                "min": 0,
                "max": 6198472,
                "min_at": "2026-02-03T06:11:20-05:00",
                "max_at": "2026-02-06T16:01:10-05:00",
                "availability_pct": 99.63,
                "incidents_count": 10,
                "total_downtime_s": 2500,
                "gaps_count": 17,
                "total_gap_s": 224490,
                "change_pct_vs_previous_period": None,
            }
        }
    )


class TimeseriesPoint(BaseModel):
    timestamp: datetime = Field(examples=[TS_EXAMPLE])
    value: float | None = Field(description="null cuando no hay datos (hueco)")


class TimeseriesResponse(BaseModel):
    interval: Literal["1min", "5min", "15min", "1h", "1d"]
    agg: Literal["mean", "min", "max"]
    points: list[TimeseriesPoint]


class DailyStats(BaseModel):
    date: date
    avg: float
    min: int
    max: int
    availability_pct: float | None
    incidents_count: int = Field(description="Incidentes que empiezan ese día")
    downtime_s: int
    coverage_pct: float = Field(description="% de las 24 h del día con datos")


class HourlyPatternCell(BaseModel):
    date: date
    hour: int = Field(ge=0, le=23)
    avg: float


class Incident(BaseModel):
    start: datetime
    end: datetime
    duration_s: int
    min_value: int
    baseline: float = Field(description="Mediana móvil de los 30 min previos al inicio")
    drop_pct: float


class Gap(BaseModel):
    start: datetime = Field(description="Última muestra antes del hueco")
    end: datetime = Field(description="Primera muestra después del hueco")
    duration_s: int
