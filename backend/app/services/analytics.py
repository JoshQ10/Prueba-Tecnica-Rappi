"""Cálculos de negocio sobre la serie de tiendas visibles.

Funciones puras: reciben el DataFrame normalizado (``timestamp``, ``visible_stores``)
y devuelven estructuras simples (dicts/listas) que los routers y el chatbot reutilizan.
Las definiciones (incidente, gap, disponibilidad) están en docs/ARQUITECTURA.md.
"""

from dataclasses import dataclass
from datetime import datetime, timedelta

import pandas as pd

from app.services.etl import TIMEZONE

SAMPLING_SECONDS = 10
GAP_THRESHOLD_SECONDS = 60
BASELINE_WINDOW = "30min"
DEFAULT_DROP_THRESHOLD = 0.5
DEFAULT_MIN_DURATION_S = 60
MAX_POINTS = 2000

INTERVALS: dict[str, str] = {
    "1min": "1min",
    "5min": "5min",
    "15min": "15min",
    "1h": "1h",
    "1d": "1D",
}
AGGREGATIONS = ("mean", "min", "max")


class InvalidRangeError(ValueError):
    """El rango de fechas pedido no es válido."""


@dataclass(frozen=True)
class Period:
    start: pd.Timestamp
    end: pd.Timestamp

    @property
    def seconds(self) -> float:
        return (self.end - self.start).total_seconds()


def to_local(value: datetime | pd.Timestamp | str) -> pd.Timestamp:
    """Convierte a Timestamp en hora Colombia; los valores sin zona se asumen locales."""
    ts = pd.Timestamp(value)
    return ts.tz_localize(TIMEZONE) if ts.tzinfo is None else ts.tz_convert(TIMEZONE)


def resolve_period(df: pd.DataFrame, start=None, end=None) -> Period:
    if df.empty:
        raise InvalidRangeError("El dataset está vacío")
    lo = to_local(start) if start is not None else df["timestamp"].iloc[0]
    hi = to_local(end) if end is not None else df["timestamp"].iloc[-1]
    if hi < lo:
        raise InvalidRangeError("'end' debe ser posterior a 'start'")
    return Period(lo, hi)


def filter_period(df: pd.DataFrame, period: Period) -> pd.DataFrame:
    mask = (df["timestamp"] >= period.start) & (df["timestamp"] <= period.end)
    return df.loc[mask]


def _overlap_seconds(start: pd.Timestamp, end: pd.Timestamp, period: Period) -> float:
    lo, hi = max(start, period.start), min(end, period.end)
    return max((hi - lo).total_seconds(), 0.0)


def _overlaps(item: dict, period: Period) -> bool:
    return item["end"] >= period.start and item["start"] <= period.end


def _round(value: float | None, digits: int = 2) -> float | None:
    return None if value is None or pd.isna(value) else round(float(value), digits)


# ---------------------------------------------------------------------------
# Gaps e incidentes (se calculan sobre el dataset completo y luego se recortan)
# ---------------------------------------------------------------------------


def detect_gaps(df: pd.DataFrame, threshold_s: int = GAP_THRESHOLD_SECONDS) -> list[dict]:
    """Huecos de monitoreo: muestras consecutivas separadas más de ``threshold_s``."""
    if len(df) < 2:
        return []
    ts = df["timestamp"].reset_index(drop=True)
    delta = ts.diff().dt.total_seconds()
    gaps = []
    for idx in delta.index[delta > threshold_s]:
        start, end = ts.iloc[idx - 1], ts.iloc[idx]
        gaps.append({"start": start, "end": end, "duration_s": int(delta.iloc[idx])})
    return gaps


def compute_baseline(df: pd.DataFrame, window: str = BASELINE_WINDOW) -> pd.Series:
    """Mediana móvil de los ``window`` previos (sin incluir la muestra actual)."""
    series = df.set_index("timestamp")["visible_stores"].astype(float)
    baseline = series.rolling(window, closed="left", min_periods=1).median()
    return pd.Series(baseline.to_numpy(), index=df.index)


def detect_incidents(
    df: pd.DataFrame,
    drop_threshold: float = DEFAULT_DROP_THRESHOLD,
    min_duration_s: int = DEFAULT_MIN_DURATION_S,
) -> list[dict]:
    """Caídas: valor < (1 - drop_threshold) × mediana móvil 30 min, durante ≥ min_duration_s."""
    if not 0 < drop_threshold < 1:
        raise ValueError("drop_threshold debe estar entre 0 y 1")
    if df.empty:
        return []
    data = df.reset_index(drop=True)
    baseline = compute_baseline(data)
    flagged = data["visible_stores"] < (1 - drop_threshold) * baseline

    incidents: list[dict] = []
    current: list[int] = []

    def close(rows: list[int]) -> None:
        if not rows:
            return
        start = data["timestamp"].iloc[rows[0]]
        end = data["timestamp"].iloc[rows[-1]] + timedelta(seconds=SAMPLING_SECONDS)
        duration = int((end - start).total_seconds())
        if duration < min_duration_s:
            return
        segment = data["visible_stores"].iloc[rows]
        ref = float(baseline.iloc[rows[0]])
        min_value = int(segment.min())
        incidents.append(
            {
                "start": start,
                "end": end,
                "duration_s": duration,
                "min_value": min_value,
                "baseline": round(ref, 2),
                "drop_pct": round((1 - min_value / ref) * 100, 2) if ref else 0.0,
            }
        )

    timestamps = data["timestamp"]
    for i in flagged.index[flagged]:
        contiguous = (
            current and (timestamps.iloc[i] - timestamps.iloc[current[-1]]).total_seconds() <= GAP_THRESHOLD_SECONDS
        )
        if current and not contiguous:
            close(current)
            current = []
        current.append(i)
    close(current)
    return incidents


def incidents_in(incidents: list[dict], period: Period) -> list[dict]:
    return [i for i in incidents if _overlaps(i, period)]


def gaps_in(gaps: list[dict], period: Period) -> list[dict]:
    return [g for g in gaps if _overlaps(g, period)]


# ---------------------------------------------------------------------------
# Métricas
# ---------------------------------------------------------------------------


def _availability(samples: int, downtime_s: float) -> float | None:
    data_seconds = samples * SAMPLING_SECONDS
    if data_seconds == 0:
        return None
    return round(max(0.0, min(100.0, (1 - downtime_s / data_seconds) * 100)), 2)


def summary(df: pd.DataFrame, period: Period, incidents: list[dict], gaps: list[dict]) -> dict:
    window = filter_period(df, period)
    period_incidents = incidents_in(incidents, period)
    period_gaps = gaps_in(gaps, period)
    downtime = sum(_overlap_seconds(i["start"], i["end"], period) for i in period_incidents)
    total_gap = sum(_overlap_seconds(g["start"], g["end"], period) for g in period_gaps)

    result = {
        "start": period.start,
        "end": period.end,
        "samples": len(window),
        "last_value": None,
        "avg": None,
        "min": None,
        "max": None,
        "min_at": None,
        "max_at": None,
        "availability_pct": _availability(len(window), downtime),
        "incidents_count": len(period_incidents),
        "total_downtime_s": int(downtime),
        "gaps_count": len(period_gaps),
        "total_gap_s": int(total_gap),
        "change_pct_vs_previous_period": None,
    }
    if window.empty:
        return result

    values = window["visible_stores"]
    result.update(
        last_value=int(values.iloc[-1]),
        avg=_round(values.mean()),
        min=int(values.min()),
        max=int(values.max()),
        min_at=window["timestamp"].loc[values.idxmin()],
        max_at=window["timestamp"].loc[values.idxmax()],
    )

    span = period.end - period.start
    previous = filter_period(df, Period(period.start - span, period.start - timedelta(seconds=1)))
    if not previous.empty and span.total_seconds() > 0:
        prev_avg = previous["visible_stores"].mean()
        if prev_avg:
            result["change_pct_vs_previous_period"] = _round((values.mean() - prev_avg) / prev_avg * 100)
    return result


def choose_interval(period: Period, max_points: int = MAX_POINTS) -> str:
    for name, freq in INTERVALS.items():
        if period.seconds / pd.Timedelta(freq).total_seconds() <= max_points:
            return name
    return "1d"


def timeseries(
    df: pd.DataFrame,
    period: Period,
    interval: str | None = None,
    agg: str = "mean",
    max_points: int = MAX_POINTS,
) -> dict:
    if agg not in AGGREGATIONS:
        raise ValueError(f"agg debe ser uno de {AGGREGATIONS}")
    if interval is None:
        interval = choose_interval(period, max_points)
    if interval not in INTERVALS:
        raise ValueError(f"interval debe ser uno de {tuple(INTERVALS)}")

    window = filter_period(df, period)
    points: list[dict] = []
    if not window.empty:
        resampled = window.set_index("timestamp")["visible_stores"].resample(INTERVALS[interval]).agg(agg)
        points = [{"timestamp": ts, "value": _round(v)} for ts, v in resampled.items()]
    return {"interval": interval, "agg": agg, "points": points}


def daily(df: pd.DataFrame, period: Period, incidents: list[dict]) -> list[dict]:
    window = filter_period(df, period)
    if window.empty:
        return []
    rows = []
    for day, group in window.groupby(window["timestamp"].dt.date):
        day_start = pd.Timestamp(day).tz_localize(TIMEZONE)
        day_period = Period(day_start, day_start + timedelta(days=1))
        day_incidents = [i for i in incidents if day_period.start <= i["start"] < day_period.end]
        downtime = sum(_overlap_seconds(i["start"], i["end"], day_period) for i in incidents_in(incidents, day_period))
        values = group["visible_stores"]
        rows.append(
            {
                "date": day,
                "avg": _round(values.mean()),
                "min": int(values.min()),
                "max": int(values.max()),
                "availability_pct": _availability(len(group), downtime),
                "incidents_count": len(day_incidents),
                "downtime_s": int(downtime),
                "coverage_pct": _round(len(group) * SAMPLING_SECONDS / 86400 * 100),
            }
        )
    return rows


def hourly_pattern(df: pd.DataFrame, period: Period) -> list[dict]:
    window = filter_period(df, period)
    if window.empty:
        return []
    ts = window["timestamp"]
    grouped = window.groupby([ts.dt.date, ts.dt.hour])["visible_stores"].mean()
    return [{"date": d, "hour": int(h), "avg": _round(v)} for (d, h), v in grouped.items()]


def compare_periods(
    df: pd.DataFrame,
    period_a: Period,
    period_b: Period,
    incidents: list[dict],
    gaps: list[dict],
) -> dict:
    a = summary(df, period_a, incidents, gaps)
    b = summary(df, period_b, incidents, gaps)
    diff = {}
    for key in ("avg", "min", "max", "availability_pct", "incidents_count", "total_downtime_s"):
        if a[key] is None or b[key] is None:
            diff[key] = None
            continue
        delta = b[key] - a[key]
        diff[key] = {
            "delta": _round(delta),
            "pct": _round(delta / a[key] * 100) if a[key] else None,
        }
    return {"period_a": a, "period_b": b, "difference_b_minus_a": diff}
