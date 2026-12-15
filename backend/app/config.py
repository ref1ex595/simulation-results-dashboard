"""Settings and the engineering review criterion.

Everything that an engineer might want to change (the limit, the assessed range,
where the CSVs live, where the database lives) is defined here, in one place.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
REPO_ROOT = BACKEND_DIR.parent


@dataclass(frozen=True)
class Criterion:
    """The supplied review rule: peak magnitude in [range_min_hz, range_max_hz] must be <= limit_mm."""

    limit_mm: float = 15.0
    range_min_hz: float = 0.0
    range_max_hz: float = 50.0

    def describe(self) -> str:
        return (
            f"Peak magnitude between {self.range_min_hz:g} and {self.range_max_hz:g} Hz "
            f"(inclusive) must be at or below {self.limit_mm:g} mm"
        )


CRITERION = Criterion()

# Two peaks closer than this are reported as "unchanged". The supplied data has
# 0.1 mm resolution, so half of that is used. This is an assumption (see DECISIONS.md).
TREND_TOLERANCE_MM = 0.05


def default_input_dir() -> Path:
    """Folder holding rev*/<Project>.csv. Override with SIM_INPUT_DIR."""
    return Path(os.environ.get("SIM_INPUT_DIR", REPO_ROOT / "Inputs")).resolve()


def default_database_url() -> str:
    """SQLite file next to the backend. Override with SIM_DATABASE_URL."""
    url = os.environ.get("SIM_DATABASE_URL")
    if url:
        return url
    data_dir = BACKEND_DIR / "data"
    data_dir.mkdir(exist_ok=True)
    return f"sqlite:///{(data_dir / 'dashboard.db').as_posix()}"
