"""Regression tests for issues found in code review (each failed before its fix)."""

from sqlalchemy import select

from app.assessment import Trend, trend
from app.config import Criterion
from app.ingest import sync
from app.models import Result
from app import services

from conftest import FAILING, PASSING


# --- trend at exactly the tolerance (floating-point subtraction) ---

def test_change_of_exactly_the_tolerance_is_unchanged():
    assert trend(15.0, 15.05) is Trend.UNCHANGED   # 15.05 - 15.0 = 0.05000000000000071 in binary
    assert trend(14.05, 14.0) is Trend.UNCHANGED
    assert trend(15.0, 15.06) is Trend.DEGRADED


# --- import state transitions and messages ---

def test_missing_file_that_returns_unchanged_is_reported_unchanged(inputs, session_factory):
    path = inputs.write("rev1", "Bracket", FAILING)
    content = path.read_text()
    with session_factory() as s:
        sync(s, inputs.path)
        path.unlink()
        sync(s, inputs.path)
        path.write_text(content, newline="")
        report = sync(s, inputs.path)
        assert report.files[0].action == "unchanged"
        assert s.scalar(select(Result)).source_file.status == "imported"


def test_file_reverted_to_last_valid_content_is_unchanged(inputs, session_factory):
    path = inputs.write("rev1", "Bracket", FAILING)
    good = path.read_text()
    with session_factory() as s:
        sync(s, inputs.path)
        path.write_text("Frequency [Hz],Magnitude [mm]\n5,abc\n10,1\n", newline="")
        sync(s, inputs.path)
        path.write_text(good, newline="")
        report = sync(s, inputs.path)
        assert report.files[0].action == "unchanged"


def test_repeated_invalid_file_still_says_previous_data_is_shown(inputs, session_factory):
    path = inputs.write("rev1", "Bracket", FAILING)
    with session_factory() as s:
        sync(s, inputs.path)
        path.write_text("Frequency [Hz],Magnitude [mm]\n5,abc\n10,1\n", newline="")
        sync(s, inputs.path)
        again = sync(s, inputs.path)
        assert again.files[0].action == "failed"
        assert "Previous valid version" in again.files[0].message


def test_removed_file_that_never_imported_does_not_claim_data_was_kept(inputs, session_factory):
    path = inputs.write("rev1", "Bracket", "Frequency [Hz],Magnitude [mm]\n5,abc\n10,1\n")
    with session_factory() as s:
        sync(s, inputs.path)
        path.unlink()
        report = sync(s, inputs.path)
        assert report.files[0].action == "missing"
        assert "kept" not in report.files[0].message
        assert "never imported" in report.files[0].message


def test_revision_name_without_a_number_gets_an_ordering_warning(inputs, session_factory):
    inputs.write("rev1", "Bracket", FAILING)
    inputs.write("final", "Bracket", PASSING)
    with session_factory() as s:
        report = sync(s, inputs.path)
        final = next(f for f in report.files if f.revision == "final")
        assert any("order" in w for w in final.warnings)
        rev1 = next(f for f in report.files if f.revision == "rev1")
        assert rev1.warnings == []


# --- comparison across different criteria ---

def test_compare_warns_when_revisions_were_judged_against_different_criteria(inputs, session_factory):
    inputs.write("rev1", "Bracket", FAILING)
    with session_factory() as s:
        sync(s, inputs.path)
        inputs.write("rev2", "Bracket", PASSING)
        sync(s, inputs.path, criterion=Criterion(limit_mm=10.0))
        c = services.compare(s, "Bracket", "rev1", "rev2")
        assert c.note and "different criteria" in c.note


# --- demand rules ---

def _three_revisions(inputs, client):
    inputs.write("rev1", "Bracket", FAILING)
    inputs.write("rev2", "Bracket", PASSING)
    client.post("/api/import")


def test_reopening_a_resolved_demand_cannot_create_two_active_demands(inputs, client):
    _three_revisions(inputs, client)
    first = client.post("/api/demands", json={"project": "Bracket", "revision": "rev1", "description": "First"}).json()
    client.patch(f"/api/demands/{first['id']}", json={"status": "Resolved"})
    second = client.post("/api/demands", json={"project": "Bracket", "revision": "rev1", "description": "Second"})
    assert second.status_code == 201
    reopen = client.patch(f"/api/demands/{first['id']}", json={"status": "Open"})
    assert reopen.status_code == 409
    assert client.get(f"/api/demands/{first['id']}").json()["status"] == "Resolved"


def test_empty_revision_and_blank_description_are_rejected(inputs, client):
    _three_revisions(inputs, client)
    assert client.post("/api/demands", json={"project": "Bracket", "revision": "", "description": "Check"}).status_code == 422
    assert client.post("/api/demands", json={"project": "Bracket", "description": "     "}).status_code == 422
    d = client.post("/api/demands", json={"project": "Bracket", "description": "Check mounts"}).json()
    assert client.patch(f"/api/demands/{d['id']}", json={"description": "    "}).status_code == 422


def test_unknown_latest_status_filter_is_rejected(inputs, client):
    _three_revisions(inputs, client)
    assert client.get("/api/demands", params={"latest_status": "Bogus"}).status_code == 422
    assert client.get("/api/demands", params={"latest_status": "PASS"}).status_code == 200


def test_import_files_endpoint_returns_problems_as_a_list(inputs, client):
    inputs.write("rev1", "Bracket", "Frequency [Hz],Magnitude [mm]\n5,abc\n10,x\n")
    client.post("/api/import")
    f = client.get("/api/import/files").json()[0]
    assert f["problems"] == ["Line 2: magnitude 'abc' is not a finite number",
                             "Line 3: magnitude 'x' is not a finite number"]
    assert f["has_stored_result"] is False
