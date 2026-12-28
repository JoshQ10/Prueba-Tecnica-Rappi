"""ETL: convierte los CSV de formato ancho en una serie temporal normalizada.

Cada CSV trae una sola fila de datos; las columnas a partir de la quinta tienen
como encabezado el timestamp (``Sun Feb 01 2026 06:59:40 GMT-0500 (...)``) y como
celda el número de tiendas visibles.
"""

import csv
from collections.abc import Iterable
from datetime import datetime
from pathlib import Path

import pandas as pd

TIMEZONE = "America/Bogota"
TIMESTAMP_FORMAT = "%a %b %d %Y %H:%M:%S"
# Sólo se parsean los primeros 24 caracteres: el resto ("GMT-0500 (hora estándar...)")
# viene con problemas de encoding y la zona horaria es fija.
TIMESTAMP_PREFIX_LEN = 24
FIRST_VALUE_COLUMN = 4
COLUMNS = ["timestamp", "visible_stores"]


def parse_header_timestamp(header: str) -> datetime:
    return datetime.strptime(header.strip()[:TIMESTAMP_PREFIX_LEN], TIMESTAMP_FORMAT)


def read_wide_csv(path: Path) -> list[tuple[datetime, float]]:
    """Lee un CSV en formato ancho y devuelve pares (timestamp, valor)."""
    with open(path, encoding="utf-8", errors="replace", newline="") as f:
        rows = list(csv.reader(f))
    if len(rows) < 2:
        return []
    header, points = rows[0], []
    for row in rows[1:]:
        for key, value in zip(header[FIRST_VALUE_COLUMN:], row[FIRST_VALUE_COLUMN:], strict=False):
            if value.strip() == "":
                continue
            points.append((parse_header_timestamp(key), float(value)))
    return points


def empty_frame() -> pd.DataFrame:
    return pd.DataFrame(
        {
            "timestamp": pd.Series(dtype=f"datetime64[ns, {TIMEZONE}]"),
            "visible_stores": pd.Series(dtype="int64"),
        }
    )


def build_dataframe(points: Iterable[tuple[datetime, float]]) -> pd.DataFrame:
    """Normaliza: zona horaria, deduplicación y orden."""
    df = pd.DataFrame(list(points), columns=COLUMNS)
    if df.empty:
        return empty_frame()
    df["timestamp"] = pd.to_datetime(df["timestamp"]).dt.tz_localize(TIMEZONE)
    df = df.drop_duplicates(subset="timestamp", keep="last")
    df = df.sort_values("timestamp").reset_index(drop=True)
    df["visible_stores"] = df["visible_stores"].round().astype("int64")
    return df


def load_raw_directory(directory: Path) -> pd.DataFrame:
    files = sorted(Path(directory).glob("*.csv"))
    if not files:
        raise FileNotFoundError(f"No hay archivos CSV en {directory}")
    points: list[tuple[datetime, float]] = []
    for path in files:
        points.extend(read_wide_csv(path))
    return build_dataframe(points)


def save_parquet(df: pd.DataFrame, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    df.to_parquet(path, index=False)


def load_parquet(path: Path) -> pd.DataFrame:
    df = pd.read_parquet(path)
    ts = pd.to_datetime(df["timestamp"])
    ts = ts.dt.tz_localize(TIMEZONE) if ts.dt.tz is None else ts.dt.tz_convert(TIMEZONE)
    df["timestamp"] = ts
    return df.sort_values("timestamp").reset_index(drop=True)
