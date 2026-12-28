import pandas as pd
import pytest

from app.services import analytics
from app.services.etl import build_dataframe
from tests.conftest import make_series


def ts(text: str) -> pd.Timestamp:
    return pd.Timestamp(text).tz_localize("America/Bogota")


@pytest.fixture
def full_period(sample_df):
    return analytics.resolve_period(sample_df)


def test_resolve_period_defaults_to_full_range(sample_df, full_period):
    assert full_period.start == sample_df["timestamp"].iloc[0]
    assert full_period.end == sample_df["timestamp"].iloc[-1]


def test_resolve_period_localizes_naive_and_converts_aware(sample_df):
    period = analytics.resolve_period(sample_df, "2026-02-01T09:00:00", "2026-02-01T15:00:00Z")
    assert period.start == ts("2026-02-01 09:00:00")
    assert period.end == ts("2026-02-01 10:00:00")


def test_resolve_period_rejects_inverted_range(sample_df):
    with pytest.raises(analytics.InvalidRangeError):
        analytics.resolve_period(sample_df, "2026-02-01T10:00", "2026-02-01T09:00")


def test_resolve_period_empty_dataset():
    with pytest.raises(analytics.InvalidRangeError):
        analytics.resolve_period(build_dataframe([]))


def test_detect_gaps(sample_df):
    gaps = analytics.detect_gaps(sample_df)
    assert len(gaps) == 1
    assert gaps[0]["start"] == ts("2026-02-01 09:19:50")
    assert gaps[0]["end"] == ts("2026-02-01 09:30:00")
    assert gaps[0]["duration_s"] == 610


def test_detect_gaps_single_row(sample_df):
    assert analytics.detect_gaps(sample_df.head(1)) == []


def test_detect_incidents(sample_df):
    incidents = analytics.detect_incidents(sample_df)
    assert len(incidents) == 1
    incident = incidents[0]
    assert incident["start"] == ts("2026-02-01 09:00:00")
    assert incident["end"] == ts("2026-02-01 09:02:00")
    assert incident["duration_s"] == 120
    assert incident["min_value"] == 100
    assert incident["baseline"] == 1000
    assert incident["drop_pct"] == 90.0


def test_detect_incidents_respects_min_duration(sample_df):
    assert analytics.detect_incidents(sample_df, min_duration_s=180) == []


def test_detect_incidents_respects_threshold(sample_df):
    # Una caída del 90 % no supera un umbral del 95 %
    assert analytics.detect_incidents(sample_df, drop_threshold=0.95) == []


def test_detect_incidents_splits_across_gap():
    points = make_series([(60, 1000), (12, 10), (30, None), (12, 10)])
    incidents = analytics.detect_incidents(build_dataframe(points))
    assert len(incidents) == 2


def test_detect_incidents_invalid_threshold(sample_df):
    with pytest.raises(ValueError):
        analytics.detect_incidents(sample_df, drop_threshold=1.5)


def test_detect_incidents_empty():
    assert analytics.detect_incidents(build_dataframe([])) == []


def test_summary_full_period(sample_df, full_period):
    incidents = analytics.detect_incidents(sample_df)
    gaps = analytics.detect_gaps(sample_df)
    result = analytics.summary(sample_df, full_period, incidents, gaps)

    assert result["samples"] == 660
    assert result["last_value"] == 1200
    assert result["min"] == 100
    assert result["max"] == 1200
    assert result["min_at"] == ts("2026-02-01 09:00:00")
    assert result["incidents_count"] == 1
    assert result["total_downtime_s"] == 120
    assert result["gaps_count"] == 1
    assert result["total_gap_s"] == 610
    # 1 - 120 / (660 × 10)
    assert result["availability_pct"] == pytest.approx(98.18, abs=0.01)
    assert result["change_pct_vs_previous_period"] is None


def test_summary_change_vs_previous_period(sample_df):
    period = analytics.resolve_period(sample_df, "2026-02-01T09:30:00", "2026-02-01T09:59:50")
    result = analytics.summary(sample_df, period, [], [])
    # Periodo anterior (09:00:10-09:29:59) incluye la caída: promedio < 1200
    assert result["change_pct_vs_previous_period"] > 0


def test_summary_empty_window(sample_df):
    period = analytics.resolve_period(sample_df, "2026-02-01T09:21:00", "2026-02-01T09:25:00")
    result = analytics.summary(sample_df, period, [], analytics.detect_gaps(sample_df))
    assert result["samples"] == 0
    assert result["avg"] is None
    assert result["availability_pct"] is None
    assert result["gaps_count"] == 1


def test_choose_interval():
    one_day = analytics.Period(ts("2026-02-01"), ts("2026-02-02"))
    assert analytics.choose_interval(one_day) == "1min"
    ten_days = analytics.Period(ts("2026-02-01"), ts("2026-02-11"))
    assert analytics.choose_interval(ten_days) == "15min"
    assert analytics.choose_interval(ten_days, max_points=5) == "1d"


def test_timeseries_marks_gaps_as_null(sample_df, full_period):
    result = analytics.timeseries(sample_df, full_period, interval="5min", agg="min")
    values = {p["timestamp"]: p["value"] for p in result["points"]}
    assert result["interval"] == "5min"
    assert values[ts("2026-02-01 09:00:00")] == 100
    assert values[ts("2026-02-01 09:20:00")] is None
    assert values[ts("2026-02-01 09:30:00")] == 1200


def test_timeseries_auto_interval(sample_df, full_period):
    assert analytics.timeseries(sample_df, full_period)["interval"] == "1min"


@pytest.mark.parametrize("kwargs", [{"agg": "sum"}, {"interval": "2h"}])
def test_timeseries_invalid_params(sample_df, full_period, kwargs):
    with pytest.raises(ValueError):
        analytics.timeseries(sample_df, full_period, **kwargs)


def test_daily(sample_df, full_period):
    rows = analytics.daily(sample_df, full_period, analytics.detect_incidents(sample_df))
    assert len(rows) == 1
    day = rows[0]
    assert day["date"].isoformat() == "2026-02-01"
    assert day["incidents_count"] == 1
    assert day["downtime_s"] == 120
    assert day["coverage_pct"] == pytest.approx(660 * 10 / 86400 * 100, abs=0.01)


def test_daily_empty(sample_df):
    period = analytics.resolve_period(sample_df, "2026-02-01T09:21:00", "2026-02-01T09:25:00")
    assert analytics.daily(sample_df, period, []) == []


def test_hourly_pattern(sample_df, full_period):
    cells = analytics.hourly_pattern(sample_df, full_period)
    assert [(c["hour"], c["avg"]) for c in cells][0] == (8, 1000)
    assert {c["hour"] for c in cells} == {8, 9}


def test_hourly_pattern_empty(sample_df):
    period = analytics.resolve_period(sample_df, "2026-02-01T09:21:00", "2026-02-01T09:25:00")
    assert analytics.hourly_pattern(sample_df, period) == []


def test_compare_periods(sample_df):
    a = analytics.resolve_period(sample_df, "2026-02-01T08:00", "2026-02-01T08:59:50")
    b = analytics.resolve_period(sample_df, "2026-02-01T09:30", "2026-02-01T09:59:50")
    result = analytics.compare_periods(sample_df, a, b, [], [])
    assert result["difference_b_minus_a"]["avg"] == {"delta": 200.0, "pct": 20.0}
    assert result["difference_b_minus_a"]["incidents_count"] == {"delta": 0, "pct": None}


def test_compare_periods_with_empty_period(sample_df):
    a = analytics.resolve_period(sample_df, "2026-02-01T09:21", "2026-02-01T09:25")
    b = analytics.resolve_period(sample_df, "2026-02-01T09:30", "2026-02-01T09:59:50")
    result = analytics.compare_periods(sample_df, a, b, [], [])
    assert result["difference_b_minus_a"]["avg"] is None
