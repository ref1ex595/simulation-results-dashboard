"""Discovering CSV files and synchronising them into the database.

Trigger: run `python -m app.ingest` (or POST /api/import, the dashboard's "Import" button).

Safe to repeat. Each file's SHA-256 hash (a fingerprint of its exact bytes) is stored:
  - same hash as last time  -> nothing to do ("unchanged")
  - new file                -> parsed, assessed, stored ("created")
  - different hash          -> samples and summary replaced in the SAME result row ("updated"),
                               so demands that point at it stay linked
  - invalid file            -> nothing stored, the reasons are reported ("failed");
                               if an older valid version exists it is kept and the report says so
  - file disappeared        -> stored data kept for traceability, reported as "missing"
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from dataclasses import asdict, dataclass, field
from datetime import datetime
from pathlib import Path

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from .assessment import assess
from .config import CRITERION, Criterion, default_database_url, default_input_dir
from .db import init_db, make_engine
from .models import Project, Result, Revision, Sample, SourceFile, utcnow
from .parsing import CsvValidationError, parse_frequency_csv


class InputDirectoryError(Exception):
    pass


def natural_sort_key(name: str) -> str:
    """'rev2' -> 'rev00000002', so 'rev10' sorts after 'rev9' as plain text."""
    return re.sub(r"\d+", lambda m: m.group().zfill(8), name.lower())


@dataclass
class DiscoveredFile:
    path: Path
    rel_path: str
    revision: str | None  # None = CSV not inside a revision folder
    project: str


@dataclass
class FileOutcome:
    file: str
    revision: str | None
    project: str | None
    action: str  # created | updated | unchanged | failed | missing
    message: str = ""
    problems: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    status: str | None = None  # PASS/FAIL/INCONCLUSIVE when stored


@dataclass
class ImportReport:
    input_dir: str
    started_at: datetime
    finished_at: datetime | None = None
    files: list[FileOutcome] = field(default_factory=list)

    @property
    def counts(self) -> dict[str, int]:
        result = {k: 0 for k in ("created", "updated", "unchanged", "failed", "missing")}
        for outcome in self.files:
            result[outcome.action] = result.get(outcome.action, 0) + 1
        return result

    def to_dict(self) -> dict:
        data = asdict(self)
        data["counts"] = self.counts
        return data


def discover(input_dir: Path) -> list[DiscoveredFile]:
    """Every <revision folder>/<project>.csv one level down. Nothing is hard-coded."""
    if not input_dir.is_dir():
        raise InputDirectoryError(f"Input folder not found: {input_dir}")
    found: list[DiscoveredFile] = []
    for entry in sorted(input_dir.iterdir(), key=lambda p: natural_sort_key(p.name)):
        if entry.is_file() and entry.suffix.lower() == ".csv":
            found.append(DiscoveredFile(entry, entry.name, None, entry.stem))
        elif entry.is_dir() and not entry.name.startswith("."):
            # Exact name breaks ties, so the order (and which of two same-name files wins) is the same on every disk.
            for csv_path in sorted(entry.iterdir(), key=lambda p: (p.name.lower(), p.name)):
                if csv_path.is_file() and csv_path.suffix.lower() == ".csv":
                    found.append(DiscoveredFile(csv_path, f"{entry.name}/{csv_path.name}", entry.name, csv_path.stem))
    return found


def _get_or_create(session: Session, model, **filters):
    obj = session.scalar(select(model).filter_by(**filters))
    if obj is None:
        obj = model(**filters)
        session.add(obj)
        session.flush()
    return obj


def _store(session: Session, source: SourceFile, found: DiscoveredFile, digest: str,
           curve, criterion: Criterion) -> tuple[str, Result]:
    project = _get_or_create(session, Project, name=found.project)
    revision = session.scalar(select(Revision).filter_by(name=found.revision))
    if revision is None:
        revision = Revision(name=found.revision, sort_key=natural_sort_key(found.revision))
        session.add(revision)
        session.flush()

    result = session.scalar(select(Result).filter_by(project_id=project.id, revision_id=revision.id))
    action = "updated" if result is not None else "created"
    if result is None:
        result = Result(project_id=project.id, revision_id=revision.id)
        session.add(result)
    else:
        session.execute(delete(Sample).where(Sample.result_id == result.id))

    a = assess(curve.frequencies_hz, curve.magnitudes_mm, criterion)
    result.source_file_id = source.id
    result.sha256 = digest
    result.imported_at = utcnow()
    result.status = a.status.value
    result.reason = a.reason
    result.peak_magnitude_mm = a.peak_magnitude_mm
    result.peak_frequency_hz = a.peak_frequency_hz
    result.margin_mm = a.margin_mm
    result.overall_peak_magnitude_mm = a.overall_peak_magnitude_mm
    result.overall_peak_frequency_hz = a.overall_peak_frequency_hz
    result.samples_in_range = a.samples_in_range
    result.exceedance_count = a.exceedance_count
    result.sample_count = len(curve.frequencies_hz)
    result.min_frequency_hz = curve.frequencies_hz[0]
    result.max_frequency_hz = curve.frequencies_hz[-1]
    result.limit_mm = a.limit_mm
    result.range_min_hz = a.range_min_hz
    result.range_max_hz = a.range_max_hz
    result.warnings_json = json.dumps(curve.warnings)
    session.flush()
    session.add_all(
        Sample(result_id=result.id, frequency_hz=f, magnitude_mm=m)
        for f, m in zip(curve.frequencies_hz, curve.magnitudes_mm)
    )
    return action, result


def _has_stored_result(session: Session, source: SourceFile) -> Result | None:
    return session.scalar(select(Result).where(Result.source_file_id == source.id))


def sync(session: Session, input_dir: Path, criterion: Criterion = CRITERION) -> ImportReport:
    report = ImportReport(input_dir=str(input_dir), started_at=utcnow())
    found_files = discover(input_dir)
    seen: set[str] = set()
    claimed: dict[tuple[str, str], str] = {}   # (revision, project) -> the file that supplies it

    for found in found_files:
        seen.add(found.rel_path)
        source = session.scalar(select(SourceFile).filter_by(rel_path=found.rel_path))
        if source is None:
            source = SourceFile(rel_path=found.rel_path, status="new")
            session.add(source)
            session.flush()  # gives it an id, which a stored result refers to
        source.revision_name, source.project_name = found.revision, found.project
        source.last_checked_at = utcnow()
        outcome = FileOutcome(file=found.rel_path, revision=found.revision, project=found.project, action="failed")
        report.files.append(outcome)

        if found.revision is None:
            source.status, source.sha256 = "error", None
            source.message = "CSV is not inside a revision folder (expected <revision>/<project>.csv)"
            outcome.problems = [source.message]
            continue

        try:
            raw = found.path.read_bytes()
        except OSError as exc:
            # Forget the old hash: once the file can be read again it is checked afresh, even if
            # its bytes never changed (otherwise it stayed "still invalid" with this read error).
            source.status, source.sha256 = "error", None
            source.message = f"Could not read file: {exc}"
            outcome.problems = [source.message]
            stored = _has_stored_result(session, source)
            if stored is not None:
                outcome.message = (f"Previous valid version (imported {stored.imported_at:%Y-%m-%d %H:%M} UTC) "
                                   "is still shown")
            continue

        # Two files for the same component and revision (rev1/Bracket.csv and rev1/Bracket.CSV
        # on a case-sensitive disk) would overwrite each other's result: the first one wins.
        target = (found.revision, found.project.casefold())
        if target in claimed:
            source.status, source.sha256 = "error", None
            source.message = (f"Another file ({claimed[target]}) already supplies {found.project} "
                              f"in {found.revision}; remove one of them")
            outcome.problems = [source.message]
            continue
        claimed[target] = found.rel_path

        if not re.search(r"\d", found.revision):
            outcome.warnings.append(
                f"Revision name '{found.revision}' has no number; revisions are ordered by name "
                "(rev1, rev2, ..., rev10), so check that it sorts where you expect"
            )

        digest = hashlib.sha256(raw).hexdigest()
        stored = _has_stored_result(session, source)
        if source.status == "error" and digest == source.sha256:
            # Same invalid bytes as last time: skip re-parsing, but keep reporting the problem.
            outcome.problems = (source.message or "").split("\n")
            outcome.message = "Unchanged since the last attempt, still invalid"
            if stored is not None:
                outcome.message += (f". Previous valid version (imported {stored.imported_at:%Y-%m-%d %H:%M} UTC) "
                                    "is still shown")
            continue
        if stored is not None and stored.sha256 == digest:
            # Same bytes as the stored data (also when a missing file comes back, or an
            # invalid edit is reverted): nothing to re-import.
            source.sha256, source.status, source.message = digest, "imported", None
            outcome.action, outcome.status = "unchanged", stored.status
            outcome.message = "Content identical to the last import"
            continue

        try:
            curve = parse_frequency_csv(raw)
        except CsvValidationError as exc:
            source.status, source.sha256 = "error", digest
            source.message = "\n".join(exc.problems)
            outcome.problems = exc.problems
            if stored is not None:
                outcome.message = (f"Previous valid version (imported {stored.imported_at:%Y-%m-%d %H:%M} UTC) "
                                   "is still shown; fix the file and import again")
            continue

        # Validation already happened above, so a database error here is unexpected: it propagates and
        # the whole import rolls back, instead of leaving a half-written state.
        action, result = _store(session, source, found, digest, curve, criterion)
        source.sha256, source.status, source.message = digest, "imported", None
        source.last_imported_at = utcnow()
        outcome.action, outcome.status = action, result.status
        outcome.warnings.extend(curve.warnings)
        outcome.message = result.reason

    for source in session.scalars(select(SourceFile)):
        if source.rel_path not in seen and source.status != "missing":
            source.status = "missing"
            source.message = (
                "File no longer in the input folder; its last imported data is kept for traceability"
                if _has_stored_result(session, source) is not None
                else "File no longer in the input folder (it was never imported successfully)"
            )
            source.last_checked_at = utcnow()
            report.files.append(FileOutcome(file=source.rel_path, revision=source.revision_name,
                                            project=source.project_name, action="missing", message=source.message))

    session.commit()
    report.finished_at = utcnow()
    return report


def format_report(report: ImportReport) -> str:
    lines = [f"Import from {report.input_dir}"]
    for o in report.files:
        line = f"  [{o.action:9}] {o.file}"
        if o.status:
            line += f"  -> {o.status}"
        lines.append(line)
        for p in o.problems:
            lines.append(f"      problem: {p}")
        for w in o.warnings:
            lines.append(f"      warning: {w}")
        if o.action in ("failed", "missing") and o.message:
            lines.append(f"      note: {o.message}")
    c = report.counts
    lines.append("Summary: " + ", ".join(f"{v} {k}" for k, v in c.items()))
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Import simulation CSVs into the dashboard database.")
    parser.add_argument("--input", type=Path, default=None, help="input folder (default: SIM_INPUT_DIR or ../Inputs)")
    parser.add_argument("--db", default=None, help="SQLAlchemy database URL (default: SIM_DATABASE_URL or backend/data/dashboard.db)")
    args = parser.parse_args(argv)

    input_dir = (args.input or default_input_dir()).resolve()
    session_factory = init_db(make_engine(args.db or default_database_url()))
    try:
        with session_factory() as session:
            report = sync(session, input_dir)
    except InputDirectoryError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 2
    print(format_report(report))
    return 1 if report.counts["failed"] else 0


if __name__ == "__main__":
    sys.exit(main())
