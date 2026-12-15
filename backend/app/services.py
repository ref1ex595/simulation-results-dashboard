"""Read and write operations behind the API.

Routes in main.py stay thin: they call these functions, which query the database
and build response objects. This keeps HTTP details out of the business logic.
"""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from .assessment import Status, Trend, trend
from .config import CRITERION, TREND_TOLERANCE_MM
from .difference import difference_curve, largest_changes
from .models import Demand, DemandEvent, Project, Result, Revision, SourceFile, utcnow
from . import schemas

PEAK_METRIC = "Peak magnitude in assessed range"


class NotFound(Exception):
    pass


class Conflict(Exception):
    pass


class InvalidRequest(Exception):
    pass


def _utc(value: datetime | None) -> datetime | None:
    # SQLite stores datetimes without a time zone; everything here is written in UTC.
    if value is not None and value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value


def _round(value: float | None, digits: int = 6) -> float | None:
    return None if value is None else round(value, digits)


def criterion_out() -> schemas.CriterionOut:
    return schemas.CriterionOut(
        limit_mm=CRITERION.limit_mm, range_min_hz=CRITERION.range_min_hz,
        range_max_hz=CRITERION.range_max_hz, description=CRITERION.describe(),
        trend_tolerance_mm=TREND_TOLERANCE_MM,
    )


# ---------- results ----------

def _results_query():
    return (
        select(Result)
        .join(Result.revision)
        .options(selectinload(Result.project), selectinload(Result.revision), selectinload(Result.source_file))
        .order_by(Revision.sort_key, Revision.name)  # name breaks ties such as rev01 / rev1
    )


def summary(result: Result) -> schemas.ResultSummary:
    return schemas.ResultSummary(
        result_id=result.id,
        project=result.project.name,
        revision=result.revision.name,
        status=result.status,
        reason=result.reason,
        peak_magnitude_mm=result.peak_magnitude_mm,
        peak_frequency_hz=result.peak_frequency_hz,
        margin_mm=result.margin_mm,
        overall_peak_magnitude_mm=result.overall_peak_magnitude_mm,
        overall_peak_frequency_hz=result.overall_peak_frequency_hz,
        samples_in_range=result.samples_in_range,
        exceedance_count=result.exceedance_count,
        sample_count=result.sample_count,
        min_frequency_hz=result.min_frequency_hz,
        max_frequency_hz=result.max_frequency_hz,
        limit_mm=result.limit_mm,
        range_min_hz=result.range_min_hz,
        range_max_hz=result.range_max_hz,
        warnings=result.warnings,
        source_file=result.source_file.rel_path,
        source_status=result.source_file.status,
        source_message=result.source_file.message,
        sha256=result.sha256,
        imported_at=_utc(result.imported_at),
    )


def _sorted_samples(result: Result) -> list[tuple[float, float]]:
    return sorted((s.frequency_hz, s.magnitude_mm) for s in result.samples)


def detail(result: Result) -> schemas.ResultDetail:
    points = _sorted_samples(result)
    below = above = None
    if result.peak_frequency_hz is not None:
        freqs = [f for f, _ in points]
        i = freqs.index(result.peak_frequency_hz)
        below = freqs[i - 1] if i > 0 else None
        above = freqs[i + 1] if i + 1 < len(freqs) else None
    return schemas.ResultDetail(
        **summary(result).model_dump(),
        samples=[schemas.SampleOut(frequency_hz=f, magnitude_mm=m) for f, m in points],
        peak_neighbour_below_hz=below,
        peak_neighbour_above_hz=above,
    )


def _project(session: Session, name: str) -> Project:
    project = session.scalar(select(Project).filter_by(name=name))
    if project is None:
        raise NotFound(f"Project '{name}' not found")
    return project


def get_project(session: Session, name: str) -> Project:
    """The project, or NotFound."""
    return _project(session, name)


def project_results(session: Session, project: Project) -> list[Result]:
    return list(session.scalars(_results_query().where(Result.project_id == project.id)))


def get_result(session: Session, project_name: str, revision_name: str) -> Result:
    project = _project(session, project_name)
    result = session.scalar(
        _results_query().options(selectinload(Result.samples))
        .where(Result.project_id == project.id, Revision.name == revision_name)
    )
    if result is None:
        raise NotFound(f"No result for project '{project_name}' in revision '{revision_name}'")
    return result


def project_image(image_dir: Path | None, name: str) -> Path | None:
    """<input folder>/<project>.png, only if it exists and really sits in that folder."""
    if image_dir is None:
        return None
    candidate = (image_dir / f"{name}.png").resolve()
    if candidate.parent != image_dir.resolve() or not candidate.is_file():
        return None
    return candidate


def list_projects(session: Session, image_dir: Path | None = None) -> list[schemas.ProjectOverview]:
    overviews = []
    for project in session.scalars(select(Project).order_by(Project.name)):
        results = project_results(session, project)
        open_count = sum(1 for d in project.demands if d.status != "Resolved")
        summaries = [summary(r) for r in results]
        first, last = (results[0], results[-1]) if len(results) > 1 else (None, None)
        delta = None
        if first and first.peak_magnitude_mm is not None and last.peak_magnitude_mm is not None:
            delta = _round(last.peak_magnitude_mm - first.peak_magnitude_mm)
        overviews.append(schemas.ProjectOverview(
            name=project.name,
            image_url=(f"/api/projects/{quote(project.name)}/image"
                       if project_image(image_dir, project.name) else None),
            revisions=summaries,
            latest=summaries[-1] if summaries else None, open_demands=open_count,
            first_to_latest_delta_mm=delta,
            first_to_latest_trend=(trend(first.peak_magnitude_mm, last.peak_magnitude_mm).value
                                   if first else Trend.NOT_COMPARABLE.value),
        ))
    return overviews


def list_revisions(session: Session) -> list[schemas.RevisionOut]:
    out = []
    for revision in session.scalars(select(Revision).order_by(Revision.sort_key, Revision.name)):
        projects = sorted(r.project.name for r in revision.results)
        out.append(schemas.RevisionOut(name=revision.name, projects=projects))
    return out


def _status_change(old: str, new: str) -> str | None:
    return None if old == new else f"{old} -> {new}"


def trace(session: Session, project_name: str) -> list[schemas.TraceEntry]:
    project = _project(session, project_name)
    entries: list[schemas.TraceEntry] = []
    previous: Result | None = None
    for result in project_results(session, project):
        delta = None
        if previous is not None and previous.peak_magnitude_mm is not None and result.peak_magnitude_mm is not None:
            delta = _round(result.peak_magnitude_mm - previous.peak_magnitude_mm)
        entries.append(schemas.TraceEntry(
            result=summary(result),
            previous_revision=previous.revision.name if previous else None,
            delta_peak_mm=delta,
            trend=(trend(previous.peak_magnitude_mm, result.peak_magnitude_mm).value
                   if previous else Trend.NOT_COMPARABLE.value),
            status_change=_status_change(previous.status, result.status) if previous else None,
        ))
        previous = result
    return entries


def compare(session: Session, project_name: str, base_name: str, target_name: str) -> schemas.Comparison:
    if base_name == target_name:
        raise InvalidRequest("Choose two different revisions to compare")
    base = get_result(session, project_name, base_name)
    target = get_result(session, project_name, target_name)
    base_f = [s.frequency_hz for s in base.samples]
    target_f = [s.frequency_hz for s in target.samples]
    same_grid = base_f == target_f
    note = None
    if not same_grid:
        only_base = sorted(set(base_f) - set(target_f))
        only_target = sorted(set(target_f) - set(base_f))
        note = ("The revisions were sampled at different frequencies "
                f"(only in {base_name}: {', '.join(f'{f:g}' for f in only_base) or 'none'} Hz; "
                f"only in {target_name}: {', '.join(f'{f:g}' for f in only_target) or 'none'} Hz). "
                "Curves are overlaid as measured and peaks are compared directly. In the difference curve, "
                "a frequency that only one revision has uses a straight-line estimate of the other "
                "revision's value (shown hollow).")
    base_rule = (base.limit_mm, base.range_min_hz, base.range_max_hz)
    target_rule = (target.limit_mm, target.range_min_hz, target.range_max_hz)
    if base_rule != target_rule:
        mismatch = (f"The revisions were judged against different criteria ({base_name}: {base.limit_mm:g} mm, "
                    f"{base.range_min_hz:g}-{base.range_max_hz:g} Hz; {target_name}: {target.limit_mm:g} mm, "
                    f"{target.range_min_hz:g}-{target.range_max_hz:g} Hz), so their PASS/FAIL results are not directly comparable.")
        note = f"{mismatch} {note}" if note else mismatch
    both_peaks = base.peak_magnitude_mm is not None and target.peak_magnitude_mm is not None
    points = difference_curve(_sorted_samples(base), _sorted_samples(target))
    decrease, increase = largest_changes(points)

    def point_out(p):
        return None if p is None else schemas.DifferencePointOut(
            frequency_hz=p.frequency_hz, delta_mm=p.delta_mm, interpolated=p.interpolated)

    return schemas.Comparison(
        project=project_name,
        base=detail(base),
        target=detail(target),
        difference=[point_out(p) for p in points],
        largest_decrease=point_out(decrease),
        largest_increase=point_out(increase),
        delta_peak_mm=_round(target.peak_magnitude_mm - base.peak_magnitude_mm) if both_peaks else None,
        peak_frequency_shift_hz=_round(target.peak_frequency_hz - base.peak_frequency_hz) if both_peaks else None,
        delta_margin_mm=_round(target.margin_mm - base.margin_mm) if both_peaks else None,
        delta_overall_peak_mm=_round(target.overall_peak_magnitude_mm - base.overall_peak_magnitude_mm),
        trend=trend(base.peak_magnitude_mm, target.peak_magnitude_mm).value,
        status_change=_status_change(base.status, target.status),
        same_frequency_grid=same_grid,
        note=note,
    )


# ---------- demands ----------

def _demand_history(session: Session, demand: Demand) -> list[schemas.DemandHistoryEntry]:
    """The component's result in the origin revision and every later one (or all, for a manual demand)."""
    results = project_results(session, demand.project)
    origin_key = demand.origin_result.revision.sort_key if demand.origin_result else None
    entries = []
    for result in results:
        if origin_key is not None and result.revision.sort_key < origin_key:
            continue
        delta = None
        if demand.origin_value_mm is not None and result.peak_magnitude_mm is not None:
            delta = _round(result.peak_magnitude_mm - demand.origin_value_mm)
        entries.append(schemas.DemandHistoryEntry(
            revision=result.revision.name,
            result_id=result.id,
            status=result.status,
            peak_magnitude_mm=result.peak_magnitude_mm,
            peak_frequency_hz=result.peak_frequency_hz,
            margin_mm=result.margin_mm,
            is_origin=result.id == demand.origin_result_id,
            delta_vs_origin_mm=delta,
            trend_vs_origin=(trend(demand.origin_value_mm, result.peak_magnitude_mm).value
                             if demand.origin_value_mm is not None else Trend.NOT_COMPARABLE.value),
        ))
    return entries


def demand_out(session: Session, demand: Demand) -> schemas.DemandOut:
    origin = None
    if demand.origin_type == "finding":
        origin = schemas.DemandOrigin(
            result_id=demand.origin_result_id,
            revision=demand.origin_revision_name,
            metric=demand.origin_metric,
            status=demand.origin_status,
            value_mm=demand.origin_value_mm,
            frequency_hz=demand.origin_frequency_hz,
            limit_mm=demand.origin_limit_mm,
            range_min_hz=demand.origin_range_min_hz,
            range_max_hz=demand.origin_range_max_hz,
            source_changed_since=bool(demand.origin_result and demand.origin_result.sha256 != demand.origin_sha256),
        )
    history = _demand_history(session, demand)
    return schemas.DemandOut(
        id=demand.id,
        project=demand.project.name,
        description=demand.description,
        status=demand.status,
        origin_type=demand.origin_type,
        origin=origin,
        history=history,
        latest=history[-1] if history else None,
        created_at=_utc(demand.created_at),
        updated_at=_utc(demand.updated_at),
        events=[schemas.DemandEventOut(at=_utc(e.at), field=e.field, old_value=e.old_value, new_value=e.new_value)
                for e in demand.events],
    )


def _demand(session: Session, demand_id: int) -> Demand:
    demand = session.get(Demand, demand_id)
    if demand is None:
        raise NotFound(f"Demand {demand_id} not found")
    return demand


def get_demand(session: Session, demand_id: int) -> schemas.DemandOut:
    return demand_out(session, _demand(session, demand_id))


def list_demands(session: Session, status: str | None = None, project: str | None = None,
                 latest_status: str | None = None, origin_revision: str | None = None) -> list[schemas.DemandOut]:
    query = select(Demand).join(Demand.project).order_by(Demand.id)
    if status:
        query = query.where(Demand.status == status)
    if project:
        query = query.where(Project.name == project)
    if origin_revision:
        query = query.where(Demand.origin_revision_name == origin_revision)
    out = [demand_out(session, d) for d in session.scalars(query)]
    if latest_status:
        out = [d for d in out if d.latest is not None and d.latest.status == latest_status]
    return out


def create_demand(session: Session, data: schemas.DemandCreate) -> schemas.DemandOut:
    # All lookups and checks first; the new Demand object is only built once they pass.
    project = _project(session, data.project)
    result = None
    if data.revision:
        result = get_result(session, data.project, data.revision)
        if result.status == Status.PASS.value:
            raise InvalidRequest(
                f"{data.project} {data.revision} passes the criterion; raise a manual demand instead "
                "(leave the revision out) if it still needs follow-up"
            )
        duplicate = session.scalar(select(Demand).where(
            Demand.origin_result_id == result.id, Demand.status != "Resolved"))
        if duplicate is not None:
            raise Conflict(f"Demand {duplicate.id} already tracks this finding ({data.project} {data.revision})")

    demand = Demand(project=project, description=data.description.strip(), status="Open")
    if result is not None:
        demand.origin_type = "finding"
        demand.origin_result = result
        demand.origin_revision_name = result.revision.name
        demand.origin_metric = PEAK_METRIC
        demand.origin_status = result.status
        demand.origin_value_mm = result.peak_magnitude_mm
        demand.origin_frequency_hz = result.peak_frequency_hz
        demand.origin_limit_mm = result.limit_mm
        demand.origin_range_min_hz = result.range_min_hz
        demand.origin_range_max_hz = result.range_max_hz
        demand.origin_sha256 = result.sha256
    else:
        demand.origin_type = "manual"
    demand.events.append(DemandEvent(field="created", new_value=demand.description))
    session.add(demand)
    try:
        session.commit()
    except IntegrityError:  # the database's own one-active-demand rule (e.g. two requests at once)
        session.rollback()
        raise Conflict(f"An active demand already tracks this finding ({data.project} {data.revision})") from None
    return demand_out(session, demand)


def _active_twin(session: Session, demand: Demand) -> Demand | None:
    """Another not-resolved demand raised from the same finding, if any."""
    if demand.origin_result_id is None:
        return None
    return session.scalar(select(Demand).where(
        Demand.origin_result_id == demand.origin_result_id, Demand.status != "Resolved", Demand.id != demand.id))


def update_demand(session: Session, demand_id: int, data: schemas.DemandUpdate) -> schemas.DemandOut:
    demand = _demand(session, demand_id)
    if data.description is None and data.status is None:
        raise InvalidRequest("Nothing to update: give a description and/or a status")
    changed = False
    if data.description is not None and data.description.strip() != demand.description:
        demand.events.append(DemandEvent(field="description", old_value=demand.description,
                                         new_value=data.description.strip()))
        demand.description = data.description.strip()
        changed = True
    if data.status is not None and data.status != demand.status:
        if demand.status == "Resolved" and (twin := _active_twin(session, demand)) is not None:
            session.rollback()
            raise Conflict(f"Cannot reopen: demand {twin.id} is already active for the same finding")
        demand.events.append(DemandEvent(field="status", old_value=demand.status, new_value=data.status))
        demand.status = data.status
        changed = True
    if changed:
        demand.updated_at = utcnow()
        try:
            session.commit()
        except IntegrityError:
            session.rollback()
            raise Conflict("Another active demand already tracks the same finding") from None
    return demand_out(session, demand)


# ---------- source files ----------

def list_source_files(session: Session) -> list[schemas.SourceFileOut]:
    out = []
    for s in session.scalars(select(SourceFile).order_by(SourceFile.rel_path)):
        has_result = session.scalar(select(Result.id).where(Result.source_file_id == s.id)) is not None
        out.append(schemas.SourceFileOut(
            file=s.rel_path, revision=s.revision_name, project=s.project_name, status=s.status,
            message=s.message,
            problems=(s.message or "").split("\n") if s.status == "error" and s.message else [],
            has_stored_result=has_result,
            last_checked_at=_utc(s.last_checked_at), last_imported_at=_utc(s.last_imported_at),
        ))
    return out
