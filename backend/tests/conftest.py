from datetime import datetime, timedelta

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from app.config import Settings, get_settings
from app.main import app
from app.repository import Repository, get_repository
from app.services.etl import build_dataframe

START = datetime(2026, 2, 1, 8, 0, 0)


def make_series(segments: list[tuple[int, int]], start: datetime = START, step_s: int = 10):
    """Construye puntos a partir de [(n_muestras, valor), ...]; valor None = hueco."""
    points, ts = [], start
    for count, value in segments:
        for _ in range(count):
            if value is not None:
                points.append((ts, float(value)))
            ts += timedelta(seconds=step_s)
    return points


@pytest.fixture
def sample_df() -> pd.DataFrame:
    """2 h de datos con una caída de 2 min y un hueco de 10 min.

    08:00-08:59:50  valor 1000 (360 muestras)
    09:00-09:01:50  valor 100  (12 muestras -> incidente de 120 s, caída 90 %)
    09:02-09:19:50  valor 1000 (108 muestras)
    09:20-09:29:50  sin datos  (hueco)
    09:30-09:59:50  valor 1200 (180 muestras)
    """
    points = make_series([(360, 1000), (12, 100), (108, 1000), (60, None), (180, 1200)])
    return build_dataframe(points)


@pytest.fixture
def repo(sample_df) -> Repository:
    repository = Repository()
    repository.set_dataframe(sample_df)
    return repository


@pytest.fixture
def settings() -> Settings:
    return Settings(
        llm_provider="anthropic",
        anthropic_api_key="test-key",
        grok_api_key="grok-test-key",
        llm_model="claude-opus-5-6",
        _env_file=None,
    )


@pytest.fixture
def client(repo, settings):
    app.dependency_overrides[get_repository] = lambda: repo
    app.dependency_overrides[get_settings] = lambda: settings
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()
