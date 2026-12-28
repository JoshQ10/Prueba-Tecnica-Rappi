"""Genera data/availability.parquet a partir de ../Archivo/*.csv.

Uso (desde backend/):  python scripts/build_dataset.py [--src DIR] [--out FILE]
"""

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.config import get_settings  # noqa: E402
from app.services import etl  # noqa: E402


def main() -> None:
    settings = get_settings()
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--src", type=Path, default=settings.raw_data_dir)
    parser.add_argument("--out", type=Path, default=settings.resolved_data_path())
    args = parser.parse_args()

    df = etl.load_raw_directory(args.src)
    etl.save_parquet(df, args.out)
    print(f"{len(df)} filas | {df['timestamp'].min()} -> {df['timestamp'].max()} | {args.out}")


if __name__ == "__main__":
    main()
