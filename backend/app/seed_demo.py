"""Create the example demands from task.md: one per component, raised from its first revision's finding.

Run after an import:  python -m app.seed_demo
Safe to repeat: a finding that already has an open demand is skipped.
"""

from __future__ import annotations

import sys

from sqlalchemy import select

from .config import default_database_url
from .db import init_db, make_engine
from .models import Project
from . import schemas, services


def seed(session, revision: str | None = None) -> list[str]:
    messages = []
    for project in session.scalars(select(Project).order_by(Project.name)):
        results = services.project_results(session, project)
        if not results:
            continue
        first = next((r for r in results if r.revision.name == revision), None) if revision else results[0]
        if first is None:
            continue
        if first.status == "PASS":
            messages.append(f"skip  {project.name} {first.revision.name}: passes, no demand needed")
            continue
        if first.status != "FAIL":
            # Inconclusive: the data does not cover the range, so there may be no peak to quote, and
            # "reduce the peak" would be the wrong request. A person raises that demand by hand.
            messages.append(f"skip  {project.name} {first.revision.name}: inconclusive, raise a demand by hand if needed")
            continue
        body = schemas.DemandCreate(
            project=project.name, revision=first.revision.name,
            description=(f"Reduce {project.name} peak displacement near {first.peak_frequency_hz:g} Hz "
                         f"({first.peak_magnitude_mm:g} mm, limit {first.limit_mm:g} mm in "
                         f"{first.range_min_hz:g}-{first.range_max_hz:g} Hz)"),
        )
        try:
            created = services.create_demand(session, body)
            messages.append(f"made  demand {created.id}: {project.name} from {first.revision.name}")
        except services.Conflict as exc:
            messages.append(f"skip  {project.name}: {exc}")
    return messages


def main() -> int:
    revision = sys.argv[1] if len(sys.argv) > 1 else None
    factory = init_db(make_engine(default_database_url()))
    with factory() as session:
        for line in seed(session, revision):
            print(line)
    return 0


if __name__ == "__main__":
    sys.exit(main())
