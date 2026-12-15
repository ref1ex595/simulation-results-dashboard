"""Shapes of the API's requests and responses (Pydantic models).

FastAPI uses these to validate input, convert output to JSON and generate the
interactive docs at /docs. Every number carries its unit in its name (_mm, _hz).
"""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints

DemandStatus = Literal["Open", "In Progress", "Resolved"]
ResultStatus = Literal["PASS", "FAIL", "INCONCLUSIVE"]
# Spaces are trimmed before the length check, so "     " is rejected rather than stored as empty.
Description = Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=2000)]


class CriterionOut(BaseModel):
    limit_mm: float
    range_min_hz: float
    range_max_hz: float
    description: str
    trend_tolerance_mm: float


class ResultSummary(BaseModel):
    result_id: int
    project: str
    revision: str
    status: str
    reason: str
    peak_magnitude_mm: float | None
    peak_frequency_hz: float | None
    margin_mm: float | None
    overall_peak_magnitude_mm: float
    overall_peak_frequency_hz: float
    samples_in_range: int
    exceedance_count: int
    sample_count: int
    min_frequency_hz: float
    max_frequency_hz: float
    limit_mm: float
    range_min_hz: float
    range_max_hz: float
    warnings: list[str]
    source_file: str
    source_status: str
    source_message: str | None
    sha256: str = Field(description="fingerprint of the CSV content these numbers came from")
    imported_at: datetime


class SampleOut(BaseModel):
    frequency_hz: float
    magnitude_mm: float


class ResultDetail(ResultSummary):
    samples: list[SampleOut]
    # The samples either side of the in-range peak: the true peak lies somewhere between them.
    peak_neighbour_below_hz: float | None
    peak_neighbour_above_hz: float | None


class ProjectOverview(BaseModel):
    name: str
    image_url: str | None = Field(default=None, description="picture of the part, if <project>.png is in the input folder")
    revisions: list[ResultSummary]
    latest: ResultSummary | None
    open_demands: int
    first_to_latest_delta_mm: float | None
    first_to_latest_trend: str


class RevisionOut(BaseModel):
    name: str
    projects: list[str]


class TraceEntry(BaseModel):
    result: ResultSummary
    previous_revision: str | None
    delta_peak_mm: float | None
    trend: str
    status_change: str | None


class DifferencePointOut(BaseModel):
    frequency_hz: float
    delta_mm: float = Field(description="target - base; negative = less displacement")
    interpolated: bool = Field(description="one side's value is a straight-line estimate between its samples")


class Comparison(BaseModel):
    project: str
    base: ResultDetail
    target: ResultDetail
    difference: list[DifferencePointOut]
    largest_decrease: DifferencePointOut | None = Field(description="at a frequency sampled in both revisions")
    largest_increase: DifferencePointOut | None = Field(description="at a frequency sampled in both revisions")
    delta_peak_mm: float | None = Field(description="target peak - base peak (0-50 Hz); negative = lower displacement")
    peak_frequency_shift_hz: float | None
    delta_margin_mm: float | None
    delta_overall_peak_mm: float
    trend: str
    status_change: str | None
    same_frequency_grid: bool
    note: str | None


class DemandHistoryEntry(BaseModel):
    revision: str
    result_id: int
    status: str
    peak_magnitude_mm: float | None
    peak_frequency_hz: float | None
    margin_mm: float | None
    is_origin: bool
    delta_vs_origin_mm: float | None
    trend_vs_origin: str


class DemandOrigin(BaseModel):
    result_id: int | None
    revision: str | None
    metric: str | None
    status: str | None
    value_mm: float | None
    frequency_hz: float | None
    limit_mm: float | None
    range_min_hz: float | None
    range_max_hz: float | None
    source_changed_since: bool = Field(description="the origin CSV was re-imported with different content after the demand was raised")


class DemandEventOut(BaseModel):
    at: datetime
    field: str
    old_value: str | None
    new_value: str | None


class DemandOut(BaseModel):
    id: int
    project: str
    description: str
    status: DemandStatus
    origin_type: Literal["finding", "manual"]
    origin: DemandOrigin | None
    history: list[DemandHistoryEntry]
    latest: DemandHistoryEntry | None
    created_at: datetime
    updated_at: datetime
    events: list[DemandEventOut]


class DemandCreate(BaseModel):
    project: str = Field(min_length=1)
    description: Description
    # Give a revision to raise the demand from that revision's finding; leave it out for a manual demand.
    # An empty string is an error, not a silent switch to a manual demand.
    revision: str | None = Field(default=None, min_length=1)


class DemandUpdate(BaseModel):
    description: Description | None = None
    status: DemandStatus | None = None


class ImportFileOut(BaseModel):
    file: str
    revision: str | None
    project: str | None
    action: str
    message: str
    problems: list[str]
    warnings: list[str]
    status: str | None


class ImportReportOut(BaseModel):
    input_dir: str
    started_at: datetime
    finished_at: datetime | None
    counts: dict[str, int]
    files: list[ImportFileOut]


class SourceFileOut(BaseModel):
    file: str
    revision: str | None
    project: str | None
    status: str
    message: str | None
    problems: list[str] = Field(description="validation problems when status is 'error'")
    has_stored_result: bool = Field(description="an earlier valid version of this file is stored and shown")
    last_checked_at: datetime
    last_imported_at: datetime | None
