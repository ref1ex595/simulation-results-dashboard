"""Database tables.

    Project 1--* Result *--1 Revision        one Result = one CSV (project x revision)
    Result  1--* Sample                      the curve points
    Result  *--1 SourceFile                  which file it came from, its hash, import errors
    Project 1--* Demand  --origin--> Result  follow-up item, with a frozen copy of the finding
    Demand  1--* DemandEvent                 audit trail of description / status changes

Unique constraints make duplicates impossible at the database level, not just in code.
"""

from __future__ import annotations

import json
from datetime import datetime, timezone

from sqlalchemy import Float, ForeignKey, Index, Integer, String, Text, UniqueConstraint, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Project(Base):
    __tablename__ = "projects"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200), unique=True)

    results: Mapped[list["Result"]] = relationship(back_populates="project")
    demands: Mapped[list["Demand"]] = relationship(back_populates="project")


class Revision(Base):
    __tablename__ = "revisions"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200), unique=True)
    # "rev2" -> "rev00000002" so rev10 sorts after rev9 (natural order) in plain SQL ORDER BY.
    sort_key: Mapped[str] = mapped_column(String(400), index=True)

    results: Mapped[list["Result"]] = relationship(back_populates="revision")


class SourceFile(Base):
    __tablename__ = "source_files"

    id: Mapped[int] = mapped_column(primary_key=True)
    rel_path: Mapped[str] = mapped_column(String(500), unique=True)  # e.g. "rev1/Bracket.csv"
    revision_name: Mapped[str | None] = mapped_column(String(200))
    project_name: Mapped[str | None] = mapped_column(String(200))
    sha256: Mapped[str | None] = mapped_column(String(64))
    status: Mapped[str] = mapped_column(String(20))  # imported | error | missing
    message: Mapped[str | None] = mapped_column(Text)
    last_checked_at: Mapped[datetime] = mapped_column(default=utcnow)
    last_imported_at: Mapped[datetime | None] = mapped_column()


class Result(Base):
    __tablename__ = "results"
    __table_args__ = (UniqueConstraint("project_id", "revision_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id"))
    revision_id: Mapped[int] = mapped_column(ForeignKey("revisions.id"))
    source_file_id: Mapped[int] = mapped_column(ForeignKey("source_files.id"))
    sha256: Mapped[str] = mapped_column(String(64))  # hash of the content these numbers came from
    imported_at: Mapped[datetime] = mapped_column(default=utcnow)

    # Calculated summary (stored so lists and demand history need no recalculation).
    status: Mapped[str] = mapped_column(String(20))
    reason: Mapped[str] = mapped_column(Text)
    peak_magnitude_mm: Mapped[float | None] = mapped_column(Float)
    peak_frequency_hz: Mapped[float | None] = mapped_column(Float)
    margin_mm: Mapped[float | None] = mapped_column(Float)
    overall_peak_magnitude_mm: Mapped[float] = mapped_column(Float)
    overall_peak_frequency_hz: Mapped[float] = mapped_column(Float)
    samples_in_range: Mapped[int] = mapped_column(Integer)
    exceedance_count: Mapped[int] = mapped_column(Integer)
    sample_count: Mapped[int] = mapped_column(Integer)
    min_frequency_hz: Mapped[float] = mapped_column(Float)
    max_frequency_hz: Mapped[float] = mapped_column(Float)
    # The criterion used, stored with the result: if the rule changes later, old results still say what they were judged against.
    limit_mm: Mapped[float] = mapped_column(Float)
    range_min_hz: Mapped[float] = mapped_column(Float)
    range_max_hz: Mapped[float] = mapped_column(Float)
    warnings_json: Mapped[str] = mapped_column(Text, default="[]")

    project: Mapped[Project] = relationship(back_populates="results")
    revision: Mapped[Revision] = relationship(back_populates="results")
    source_file: Mapped[SourceFile] = relationship()
    samples: Mapped[list["Sample"]] = relationship(
        back_populates="result", order_by="Sample.frequency_hz", cascade="all, delete-orphan"
    )

    @property
    def warnings(self) -> list[str]:
        return json.loads(self.warnings_json or "[]")


class Sample(Base):
    __tablename__ = "samples"
    __table_args__ = (UniqueConstraint("result_id", "frequency_hz"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    result_id: Mapped[int] = mapped_column(ForeignKey("results.id", ondelete="CASCADE"), index=True)
    frequency_hz: Mapped[float] = mapped_column(Float)
    magnitude_mm: Mapped[float] = mapped_column(Float)

    result: Mapped[Result] = relationship(back_populates="samples")


DEMAND_STATUSES = ("Open", "In Progress", "Resolved")


class Demand(Base):
    __tablename__ = "demands"
    # At most one active (not Resolved) demand per originating finding, enforced by the database.
    __table_args__ = (
        Index("uq_active_demand_per_origin", "origin_result_id", unique=True,
              sqlite_where=text("status != 'Resolved'"), postgresql_where=text("status != 'Resolved'")),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id"))
    description: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(20), default="Open")
    origin_type: Mapped[str] = mapped_column(String(20))  # finding | manual
    created_at: Mapped[datetime] = mapped_column(default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(default=utcnow)

    # Link to the source result, plus a frozen copy of the finding as it was when the demand was raised.
    # The copy survives even if that CSV is re-imported with different numbers later.
    origin_result_id: Mapped[int | None] = mapped_column(ForeignKey("results.id"))
    origin_revision_name: Mapped[str | None] = mapped_column(String(200))
    origin_metric: Mapped[str | None] = mapped_column(String(200))
    origin_status: Mapped[str | None] = mapped_column(String(20))
    origin_value_mm: Mapped[float | None] = mapped_column(Float)
    origin_frequency_hz: Mapped[float | None] = mapped_column(Float)
    origin_limit_mm: Mapped[float | None] = mapped_column(Float)
    origin_range_min_hz: Mapped[float | None] = mapped_column(Float)
    origin_range_max_hz: Mapped[float | None] = mapped_column(Float)
    origin_sha256: Mapped[str | None] = mapped_column(String(64))

    project: Mapped[Project] = relationship(back_populates="demands")
    origin_result: Mapped[Result | None] = relationship()
    events: Mapped[list["DemandEvent"]] = relationship(
        back_populates="demand", order_by="DemandEvent.id", cascade="all, delete-orphan"
    )


class DemandEvent(Base):
    __tablename__ = "demand_events"

    id: Mapped[int] = mapped_column(primary_key=True)
    demand_id: Mapped[int] = mapped_column(ForeignKey("demands.id", ondelete="CASCADE"), index=True)
    at: Mapped[datetime] = mapped_column(default=utcnow)
    field: Mapped[str] = mapped_column(String(50))  # created | status | description
    old_value: Mapped[str | None] = mapped_column(Text)
    new_value: Mapped[str | None] = mapped_column(Text)

    demand: Mapped[Demand] = relationship(back_populates="events")
