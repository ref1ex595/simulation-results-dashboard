import pytest
from sqlalchemy import func, select

from app.ingest import InputDirectoryError, natural_sort_key, sync
from app.models import Result, Revision, Sample, SourceFile

from conftest import FAILING, PASSING


def count(session, model):
    return session.scalar(select(func.count()).select_from(model))


def test_first_import_creates_and_repeat_import_changes_nothing(inputs, session_factory):
    inputs.write("rev1", "Bracket", FAILING)
    inputs.write("rev1", "Lens", PASSING)
    with session_factory() as s:
        first = sync(s, inputs.path)
        assert first.counts["created"] == 2
        samples_after_first = count(s, Sample)
        second = sync(s, inputs.path)
        assert second.counts == {"created": 0, "updated": 0, "unchanged": 2, "failed": 0, "missing": 0}
        assert count(s, Result) == 2
        assert count(s, Sample) == samples_after_first == 2 * len(FAILING)
        assert count(s, Revision) == 1


def test_changed_file_updates_the_same_result_row(inputs, session_factory):
    path = inputs.write("rev1", "Bracket", FAILING)
    with session_factory() as s:
        sync(s, inputs.path)
        before = s.scalar(select(Result))
        old_id, old_hash = before.id, before.sha256

        path.write_text(path.read_text() + "250,0.1\n", newline="")
        report = sync(s, inputs.path)
        assert report.counts["updated"] == 1
        after = s.scalar(select(Result))
        assert after.id == old_id and after.sha256 != old_hash
        assert count(s, Sample) == len(FAILING) + 1
        assert count(s, Result) == 1


def test_new_revisions_and_projects_are_discovered_in_natural_order(inputs, session_factory):
    for rev in ("rev1", "rev2", "rev10", "rev9"):
        inputs.write(rev, "Bracket", FAILING)
    inputs.write("rev2", "Bumper", PASSING)
    with session_factory() as s:
        report = sync(s, inputs.path)
        assert report.counts["created"] == 5
        names = list(s.scalars(select(Revision.name).order_by(Revision.sort_key)))
        assert names == ["rev1", "rev2", "rev9", "rev10"]


def test_bad_file_is_reported_and_others_still_import(inputs, session_factory):
    inputs.write("rev1", "Bracket", FAILING)
    inputs.write("rev1", "Lens", "Frequency [Hz],Magnitude [mm]\n5,abc\n10,2\n")
    with session_factory() as s:
        report = sync(s, inputs.path)
        assert report.counts["created"] == 1 and report.counts["failed"] == 1
        failed = next(f for f in report.files if f.action == "failed")
        assert failed.file == "rev1/Lens.csv" and "Line 2" in failed.problems[0]
        assert count(s, Result) == 1
        # Still reported on the next run, without re-parsing
        again = sync(s, inputs.path)
        assert again.counts["failed"] == 1 and again.counts["unchanged"] == 1


def test_file_that_becomes_invalid_keeps_last_valid_data(inputs, session_factory):
    path = inputs.write("rev1", "Bracket", FAILING)
    with session_factory() as s:
        sync(s, inputs.path)
        path.write_text("Frequency [Hz],Magnitude [m]\n5,0.001\n10,0.002\n", newline="")
        report = sync(s, inputs.path)
        assert report.counts["failed"] == 1
        assert "Previous valid version" in report.files[0].message
        result = s.scalar(select(Result))
        assert result.peak_magnitude_mm == 19.0
        assert result.source_file.status == "error"


def test_removed_file_is_reported_missing_and_data_kept(inputs, session_factory):
    path = inputs.write("rev1", "Bracket", FAILING)
    with session_factory() as s:
        sync(s, inputs.path)
        path.unlink()
        report = sync(s, inputs.path)
        assert report.counts["missing"] == 1
        assert count(s, Result) == 1
        assert s.scalar(select(SourceFile)).status == "missing"
        assert sync(s, inputs.path).counts["missing"] == 0  # reported once, not every time


def test_csv_outside_a_revision_folder_is_reported(inputs, session_factory):
    (inputs.path / "Stray.csv").write_text("Frequency [Hz],Magnitude [mm]\n1,1\n2,2\n")
    with session_factory() as s:
        report = sync(s, inputs.path)
        assert report.counts["failed"] == 1
        assert "not inside a revision folder" in report.files[0].problems[0]


def test_non_csv_files_are_ignored(inputs, session_factory):
    inputs.write("rev1", "Bracket", FAILING)
    (inputs.path / "Bracket.png").write_bytes(b"\x89PNG")
    (inputs.path / "rev1" / "notes.txt").write_text("hello")
    with session_factory() as s:
        assert len(sync(s, inputs.path).files) == 1


def test_missing_input_folder_raises(tmp_path, session_factory):
    with session_factory() as s, pytest.raises(InputDirectoryError):
        sync(s, tmp_path / "nope")


def test_natural_sort_key():
    assert sorted(["rev10", "rev2", "Rev1"], key=natural_sort_key) == ["Rev1", "rev2", "rev10"]
