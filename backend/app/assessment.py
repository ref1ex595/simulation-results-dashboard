"""Metric calculations: peak finding, the pass/fail rule, and revision-to-revision trends.

Pure functions only (numbers in, numbers out), so they are easy to test and reuse.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum
from typing import Sequence

from .config import CRITERION, TREND_TOLERANCE_MM, Criterion


class Status(str, Enum):
    PASS = "PASS"
    FAIL = "FAIL"
    # Not enough data to claim a pass (for example the file stops before 50 Hz).
    INCONCLUSIVE = "INCONCLUSIVE"


class Trend(str, Enum):
    IMPROVED = "improved"
    DEGRADED = "degraded"
    UNCHANGED = "unchanged"
    NOT_COMPARABLE = "not comparable"


@dataclass(frozen=True)
class Assessment:
    status: Status
    reason: str
    limit_mm: float
    range_min_hz: float
    range_max_hz: float
    peak_magnitude_mm: float | None      # highest value inside the assessed range
    peak_frequency_hz: float | None
    margin_mm: float | None              # limit - peak; negative means over the limit
    overall_peak_magnitude_mm: float     # highest value over the whole file (context only)
    overall_peak_frequency_hz: float
    samples_in_range: int
    exceedance_count: int                # samples in range above the limit


def _highest(points: Sequence[tuple[float, float]]) -> tuple[float, float]:
    """Highest magnitude; on a tie the lowest frequency wins (points are sorted by frequency)."""
    best = points[0]
    for point in points[1:]:
        if point[1] > best[1]:
            best = point
    return best


def assess(
    frequencies_hz: Sequence[float],
    magnitudes_mm: Sequence[float],
    criterion: Criterion = CRITERION,
) -> Assessment:
    if not frequencies_hz or len(frequencies_hz) != len(magnitudes_mm):
        raise ValueError("assess() needs equal-length, non-empty frequency and magnitude lists")

    points = sorted(zip(frequencies_hz, magnitudes_mm), key=lambda p: p[0])
    overall_f, overall_m = _highest(points)
    in_range = [p for p in points if criterion.range_min_hz <= p[0] <= criterion.range_max_hz]
    rng = f"{criterion.range_min_hz:g}-{criterion.range_max_hz:g} Hz"

    common = dict(
        limit_mm=criterion.limit_mm,
        range_min_hz=criterion.range_min_hz,
        range_max_hz=criterion.range_max_hz,
        overall_peak_magnitude_mm=overall_m,
        overall_peak_frequency_hz=overall_f,
        samples_in_range=len(in_range),
    )

    if not in_range:
        return Assessment(
            status=Status.INCONCLUSIVE,
            reason=f"No samples inside the assessed range {rng}, so the criterion cannot be checked",
            peak_magnitude_mm=None, peak_frequency_hz=None, margin_mm=None, exceedance_count=0,
            **common,
        )

    peak_f, peak_m = _highest(in_range)
    margin = round(criterion.limit_mm - peak_m, 9)
    exceed = sum(1 for _, m in in_range if m > criterion.limit_mm)
    found = dict(peak_magnitude_mm=peak_m, peak_frequency_hz=peak_f, margin_mm=margin, exceedance_count=exceed)

    if peak_m > criterion.limit_mm:
        return Assessment(
            status=Status.FAIL,
            reason=(f"Peak {peak_m:g} mm at {peak_f:g} Hz is above the {criterion.limit_mm:g} mm limit "
                    f"by {-margin:g} mm ({exceed} sample(s) over the limit in {rng})"),
            **found, **common,
        )

    last_f = points[-1][0]
    if last_f < criterion.range_max_hz:
        # A pass would be misleading: a higher peak could sit in the part of the range with no data.
        return Assessment(
            status=Status.INCONCLUSIVE,
            reason=(f"Highest sample {peak_m:g} mm is within the limit, but the data stops at {last_f:g} Hz, "
                    f"before the end of the assessed range {rng}"),
            **found, **common,
        )

    return Assessment(
        status=Status.PASS,
        reason=(f"Peak {peak_m:g} mm at {peak_f:g} Hz is at or below the {criterion.limit_mm:g} mm limit "
                f"(margin {margin:g} mm) in {rng}"),
        **found, **common,
    )


def trend(previous_peak_mm: float | None, current_peak_mm: float | None,
          tolerance_mm: float = TREND_TOLERANCE_MM) -> Trend:
    """Lower displacement is better. Compares the in-range peaks of two revisions."""
    if previous_peak_mm is None or current_peak_mm is None:
        return Trend.NOT_COMPARABLE
    # Round away binary floating-point noise first: 15.05 - 15.0 is 0.05000000000000071 otherwise.
    delta = round(current_peak_mm - previous_peak_mm, 9)
    if delta < -tolerance_mm:
        return Trend.IMPROVED
    if delta > tolerance_mm:
        return Trend.DEGRADED
    return Trend.UNCHANGED
