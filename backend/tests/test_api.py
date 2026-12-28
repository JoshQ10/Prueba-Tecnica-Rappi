import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.repository import Repository, get_repository

API = "/api/v1"


def test_root(client):
    assert client.get("/").json()["docs"] == "/docs"


def test_health(client):
    assert client.get(f"{API}/health").json() == {
        "status": "ok",
        "dataset_loaded": True,
        "rows": 660,
    }


def test_health_and_endpoints_without_dataset():
    app.dependency_overrides[get_repository] = lambda: Repository()
    try:
        with TestClient(app) as c:
            assert c.get(f"{API}/health").json()["dataset_loaded"] is False
            assert c.get(f"{API}/metrics/summary").status_code == 503
    finally:
        app.dependency_overrides.clear()


def test_data_range(client):
    body = client.get(f"{API}/data/range").json()
    assert body == {
        "start": "2026-02-01T08:00:00-05:00",
        "end": "2026-02-01T09:59:50-05:00",
        "rows": 660,
        "sampling_seconds": 10,
    }


def test_summary(client):
    body = client.get(f"{API}/metrics/summary").json()
    assert body["incidents_count"] == 1
    assert body["min_at"] == "2026-02-01T09:00:00-05:00"
    assert body["gaps_count"] == 1


def test_summary_filtered(client):
    body = client.get(
        f"{API}/metrics/summary",
        params={"start": "2026-02-01T09:30:00-05:00", "end": "2026-02-01T09:59:50-05:00"},
    ).json()
    assert body["min"] == 1200
    assert body["incidents_count"] == 0


def test_summary_invalid_range(client):
    response = client.get(f"{API}/metrics/summary", params={"start": "2026-02-02", "end": "2026-02-01"})
    assert response.status_code == 400
    assert "end" in response.json()["detail"]


def test_summary_invalid_date(client):
    assert client.get(f"{API}/metrics/summary", params={"start": "ayer"}).status_code == 422


def test_timeseries(client):
    body = client.get(f"{API}/metrics/timeseries", params={"interval": "15min"}).json()
    assert body["interval"] == "15min"
    assert body["agg"] == "mean"
    assert len(body["points"]) == 8
    assert body["points"][0] == {"timestamp": "2026-02-01T08:00:00-05:00", "value": 1000.0}


def test_timeseries_invalid_interval(client):
    assert client.get(f"{API}/metrics/timeseries", params={"interval": "2h"}).status_code == 422


def test_daily(client):
    body = client.get(f"{API}/metrics/daily").json()
    assert body[0]["date"] == "2026-02-01"
    assert body[0]["incidents_count"] == 1


def test_hourly_pattern(client):
    body = client.get(f"{API}/metrics/hourly-pattern").json()
    assert body[0] == {"date": "2026-02-01", "hour": 8, "avg": 1000.0}


def test_incidents(client):
    body = client.get(f"{API}/incidents").json()
    assert body == [
        {
            "start": "2026-02-01T09:00:00-05:00",
            "end": "2026-02-01T09:02:00-05:00",
            "duration_s": 120,
            "min_value": 100,
            "baseline": 1000.0,
            "drop_pct": 90.0,
        }
    ]


def test_incidents_params(client):
    assert client.get(f"{API}/incidents", params={"min_duration_s": 300}).json() == []
    assert client.get(f"{API}/incidents", params={"drop_threshold": 1.2}).status_code == 422


def test_gaps(client):
    body = client.get(f"{API}/gaps").json()
    assert body == [
        {
            "start": "2026-02-01T09:19:50-05:00",
            "end": "2026-02-01T09:30:00-05:00",
            "duration_s": 610,
        }
    ]


def test_openapi_documents_all_endpoints(client):
    paths = client.get("/openapi.json").json()["paths"]
    expected = {
        "/api/v1/health",
        "/api/v1/data/range",
        "/api/v1/metrics/summary",
        "/api/v1/metrics/timeseries",
        "/api/v1/metrics/daily",
        "/api/v1/metrics/hourly-pattern",
        "/api/v1/incidents",
        "/api/v1/gaps",
        "/api/v1/chat",
    }
    assert expected <= set(paths)
    assert client.get("/docs").status_code == 200


def test_cors_allows_configured_origin(client):
    response = client.get(f"{API}/health", headers={"Origin": "http://localhost:5173"})
    assert response.headers["access-control-allow-origin"] == "http://localhost:5173"


def test_summary_incident_params(client):
    # La caída de la muestra es del 90 % y dura 120 s
    default = client.get(f"{API}/metrics/summary").json()
    strict = client.get(f"{API}/metrics/summary", params={"drop_threshold": 0.95}).json()
    long_only = client.get(f"{API}/metrics/summary", params={"min_duration_s": 180}).json()

    assert default["incidents_count"] == 1
    assert default["total_downtime_s"] == 120
    for body in (strict, long_only):
        assert body["incidents_count"] == 0
        assert body["total_downtime_s"] == 0
        assert body["availability_pct"] == 100.0
    assert strict["avg"] == default["avg"]


def test_daily_incident_params(client):
    day = client.get(f"{API}/metrics/daily", params={"min_duration_s": 180}).json()[0]
    assert day["incidents_count"] == 0
    assert day["downtime_s"] == 0
    assert day["availability_pct"] == 100.0


@pytest.mark.parametrize("endpoint", ["metrics/summary", "metrics/daily", "incidents"])
@pytest.mark.parametrize("params", [{"drop_threshold": 0}, {"drop_threshold": 1}, {"min_duration_s": 5}])
def test_incident_params_validation(client, endpoint, params):
    assert client.get(f"{API}/{endpoint}", params=params).status_code == 422
