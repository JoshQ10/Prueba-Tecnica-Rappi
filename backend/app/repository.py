"""Acceso al dataset cargado en memoria y caché de cálculos sobre el dataset completo."""

from functools import lru_cache
from pathlib import Path

import pandas as pd

from app.services import analytics, etl


class DatasetNotLoadedError(RuntimeError):
    pass


class Repository:
    def __init__(self) -> None:
        self._df: pd.DataFrame | None = None

    @property
    def loaded(self) -> bool:
        return self._df is not None

    def load(self, path: Path) -> None:
        self.set_dataframe(etl.load_parquet(path))

    def set_dataframe(self, df: pd.DataFrame) -> None:
        self._df = df
        self.incidents.cache_clear()
        self.gaps.cache_clear()

    @property
    def df(self) -> pd.DataFrame:
        if self._df is None:
            raise DatasetNotLoadedError("El dataset no está cargado")
        return self._df

    # lru_cache sobre métodos: el Repository es un singleton, así que no hay fuga relevante.
    @lru_cache(maxsize=32)  # noqa: B019
    def incidents(
        self,
        drop_threshold: float = analytics.DEFAULT_DROP_THRESHOLD,
        min_duration_s: int = analytics.DEFAULT_MIN_DURATION_S,
    ) -> list[dict]:
        return analytics.detect_incidents(self.df, drop_threshold, min_duration_s)

    @lru_cache(maxsize=1)  # noqa: B019
    def gaps(self) -> list[dict]:
        return analytics.detect_gaps(self.df)


repository = Repository()


def get_repository() -> Repository:
    return repository
