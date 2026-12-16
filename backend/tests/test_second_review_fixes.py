"""Regression tests for the issues found in the second code review (each failed before its fix)."""

from pathlib import Path

from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app import ingest
from app.ingest import DiscoveredFile, sync
from app.main import create_app
from app.models import Demand, Result, SourceFile
from app.seed_demo import seed

from conftest import FAILING, PASSING


# --- a file that could not be read once is checked afresh when it can be read again ---

def test_file_readable_again_after_a_read_error_is_not_stuck_as_invalid(inputs, session_factory, monkeypatch):
    path = inputs.write("rev1", "Bracket", FAILING)
    with session_factory() as s:
        assert sync(s, inputs.path).counts["created"] == 1

        real_read = Path.read_bytes
        def locked(self):
            if self == path:
                raise PermissionError("locked by another program")
            return real_read(self)
        monkeypatch.setattr(Path, "read_bytes", locked)
        report = sync(s, inputs.path)
        assert report.files[0].action == "failed"
        assert "Could not read file" in report.files[0].problems[0]
        assert "Previous valid version" in report.files[0].message

        monkeypatch.setattr(Path, "read_bytes", real_read)   # same bytes as before, readable again
        report = sync(s, inputs.path)
        assert report.files[0].action == "unchanged"
        assert s.scalar(select(SourceFile)).status == "imported"


# --- two files for one component and revision must not overwrite each other ---

def test_second_file_for_the_same_component_and_revision_is_refused(inputs, session_factory, monkeypatch):
    first = inputs.write("rev1", "Bracket", FAILING)
    second = inputs.write("rev1", "Other", PASSING)
    # A case-sensitive disk can hold rev1/Bracket.csv and rev1/Bracket.CSV; Windows cannot, so fake the listing.
    monkeypatch.setattr(ingest, "discover", lambda _dir: [
        DiscoveredFile(first, "rev1/Bracket.CSV", "rev1", "Bracket"),
        DiscoveredFile(second, "rev1/Bracket.csv", "rev1", "Bracket"),
    ])
    with session_factory() as s:
        for _ in range(2):   # the second run must not let the refused file take over either
            report = sync(s, inputs.path)
            assert report.files[1].action == "failed"
            assert "already supplies Bracket in rev1" in report.files[1].problems[0]
            assert s.scalar(select(func.count()).select_from(Result)) == 1
            assert s.scalar(select(Result)).status == "FAIL"   # still the first file's data


# --- demo demands only for failures; an inconclusive first revision no longer crashes ---

def test_seed_skips_inconclusive_results_instead_of_crashing(inputs, session_factory):
    inputs.write("rev1", "Bracket", [(60, 1.0), (200, 0.5)])                   # nothing in 0-50 Hz: no peak
    inputs.write("rev1", "Lens", [(5, 1.0), (20, 3.0), (40, 4.0)])             # stops before 50 Hz
    inputs.write("rev1", "Housing", FAILING)
    with session_factory() as s:
        sync(s, inputs.path)
        statuses = {r.project.name: r.status for r in s.scalars(select(Result))}
        assert statuses == {"Bracket": "INCONCLUSIVE", "Lens": "INCONCLUSIVE", "Housing": "FAIL"}
        messages = seed(s)
        assert sum("inconclusive" in m for m in messages) == 2
        assert [d.project.name for d in s.scalars(select(Demand))] == ["Housing"]


# --- an incomplete frontend build must not stop the server from starting ---

def test_incomplete_frontend_build_is_not_served_and_does_not_crash(tmp_path, inputs):
    dist = tmp_path / "dist"
    dist.mkdir()
    (dist / "index.html").write_text("<!doctype html>", encoding="utf-8")   # no assets folder
    app = create_app(database_url=f"sqlite:///{(tmp_path / 'a.db').as_posix()}", input_dir=inputs.path,
                     frontend_dir=dist)
    with TestClient(app) as c:
        assert c.get("/api/health").status_code == 200
        assert c.get("/projects/Bracket").status_code == 404   # page not served, API still up


def test_complete_frontend_build_is_served_for_page_addresses(tmp_path, inputs):
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<!doctype html><title>t</title>", encoding="utf-8")
    app = create_app(database_url=f"sqlite:///{(tmp_path / 'a.db').as_posix()}", input_dir=inputs.path,
                     frontend_dir=dist)
    with TestClient(app) as c:
        page = c.get("/projects/Bracket")
        assert page.status_code == 200 and "<title>t</title>" in page.text
        assert page.headers["cache-control"] == "no-cache"
        assert c.get("/api/nope").status_code == 404


# --- paths the first review left untested ---

def test_resolved_demand_can_be_reopened_when_no_twin_is_active(inputs, client):
    inputs.write("rev1", "Bracket", FAILING)
    client.post("/api/import")
    d = client.post("/api/demands", json={"project": "Bracket", "revision": "rev1", "description": "Check"}).json()
    assert client.patch(f"/api/demands/{d['id']}", json={"status": "Resolved"}).status_code == 200
    reopened = client.patch(f"/api/demands/{d['id']}", json={"status": "Open"})
    assert reopened.status_code == 200 and reopened.json()["status"] == "Open"
