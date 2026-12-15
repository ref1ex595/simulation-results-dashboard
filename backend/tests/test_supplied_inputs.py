"""Regression check against the supplied Inputs/ folder (skipped if it is not present)."""

import pytest

from app.config import REPO_ROOT
from app.ingest import sync

SUPPLIED = REPO_ROOT / "Inputs"

# Read off the supplied files by hand and by a separate script; the code must agree.
EXPECTED = {
    ("rev1", "Bracket"): ("FAIL", 19.9, 37.6),
    ("rev1", "Housing"): ("FAIL", 16.7, 37.6),
    ("rev1", "Lens"): ("FAIL", 18.0, 37.8),
    ("rev2", "Bracket"): ("FAIL", 22.0, 37.8),
    ("rev2", "Housing"): ("PASS", 14.9, 37.8),
    ("rev2", "Lens"): ("FAIL", 16.1, 37.8),
    ("rev3", "Bracket"): ("PASS", 13.8, 37.8),
    ("rev3", "Housing"): ("PASS", 14.2, 37.8),
    ("rev3", "Lens"): ("FAIL", 17.5, 37.8),
}


@pytest.mark.skipif(not SUPPLIED.is_dir(), reason="supplied Inputs/ folder not present")
def test_supplied_files_give_expected_results(session_factory):
    from sqlalchemy import select

    from app.models import Result

    with session_factory() as s:
        report = sync(s, SUPPLIED)
        assert report.counts["failed"] == 0
        got = {(r.revision.name, r.project.name): (r.status, r.peak_magnitude_mm, r.peak_frequency_hz)
               for r in s.scalars(select(Result))}
    for key, value in EXPECTED.items():
        assert got[key] == value, key
