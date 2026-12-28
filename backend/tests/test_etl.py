from datetime import datetime

import pytest

from app.config import BACKEND_DIR
from app.services import etl

HEADER_PREFIX = "Plot name,metric (sf_metric),Value Prefix,Value Suffix"


def ts_header(text: str) -> str:
    # Reproduce el encoding roto de los archivos originales
    return f"{text} GMT-0500 (hora estÃ¡ndar de Colombia)"


def write_csv(path, stamps, values):
    header = HEADER_PREFIX + "," + ",".join(ts_header(s) for s in stamps)
    row = "NOW,synthetic_monitoring_visible_stores,,," + ",".join(values)
    path.write_text(header + "\n" + row + "\n", encoding="utf-8")


def test_parse_header_timestamp_ignores_broken_suffix():
    parsed = etl.parse_header_timestamp(ts_header("Sun Feb 01 2026 06:59:40"))
    assert parsed == datetime(2026, 2, 1, 6, 59, 40)


def test_read_wide_csv_skips_empty_cells(tmp_path):
    path = tmp_path / "a.csv"
    write_csv(
        path,
        ["Sun Feb 01 2026 07:00:00", "Sun Feb 01 2026 07:00:10", "Sun Feb 01 2026 07:00:20"],
        ["10", "", "30"],
    )
    points = etl.read_wide_csv(path)
    assert [v for _, v in points] == [10.0, 30.0]


def test_read_wide_csv_header_only(tmp_path):
    path = tmp_path / "empty.csv"
    path.write_text(HEADER_PREFIX + "\n", encoding="utf-8")
    assert etl.read_wide_csv(path) == []


def test_load_raw_directory_deduplicates_and_sorts(tmp_path):
    write_csv(tmp_path / "b.csv", ["Sun Feb 01 2026 07:00:10", "Sun Feb 01 2026 07:00:20"], ["2", "3"])
    write_csv(tmp_path / "a.csv", ["Sun Feb 01 2026 07:00:00", "Sun Feb 01 2026 07:00:10"], ["1", "2"])
    df = etl.load_raw_directory(tmp_path)

    assert len(df) == 3
    assert df["visible_stores"].tolist() == [1, 2, 3]
    assert df["timestamp"].is_monotonic_increasing
    assert str(df["timestamp"].dt.tz) == etl.TIMEZONE
    assert df["timestamp"].iloc[0].isoformat() == "2026-02-01T07:00:00-05:00"


def test_load_raw_directory_without_csv(tmp_path):
    with pytest.raises(FileNotFoundError):
        etl.load_raw_directory(tmp_path)


def test_build_dataframe_empty():
    df = etl.build_dataframe([])
    assert df.empty
    assert list(df.columns) == etl.COLUMNS


def test_parquet_roundtrip_keeps_timezone(tmp_path, sample_df):
    path = tmp_path / "out" / "data.parquet"
    etl.save_parquet(sample_df, path)
    loaded = etl.load_parquet(path)
    assert len(loaded) == len(sample_df)
    assert str(loaded["timestamp"].dt.tz) == etl.TIMEZONE
    assert loaded["timestamp"].iloc[0] == sample_df["timestamp"].iloc[0]


def test_committed_dataset_matches_profile():
    path = BACKEND_DIR / "data" / "availability.parquet"
    if not path.exists():
        pytest.skip("Dataset no generado")
    df = etl.load_parquet(path)
    assert len(df) == 67141
    assert df["timestamp"].iloc[0].isoformat() == "2026-02-01T06:11:20-05:00"
    assert df["timestamp"].iloc[-1].isoformat() == "2026-02-11T15:00:00-05:00"
    assert df["timestamp"].is_unique
