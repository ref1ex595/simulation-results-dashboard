"""Difference between two frequency responses (target minus base), as pure functions.

The revisions are not always sampled at the same frequencies (rev1 has 37.6 Hz where rev2
has 37.8 Hz). At a frequency only one revision has, the other revision's value is estimated
with a straight line between its two neighbouring samples, the same straight line the chart
draws. Such points are flagged `interpolated` so the UI can show them differently.
Nothing is extrapolated: frequencies outside the range both revisions cover are left out.
"""

from __future__ import annotations

from bisect import bisect_left
from dataclasses import dataclass


@dataclass(frozen=True)
class DifferencePoint:
    frequency_hz: float
    delta_mm: float          # target - base; negative = less displacement
    interpolated: bool       # True when one side's value is a straight-line estimate


def value_at(freqs: list[float], mags: list[float], f: float) -> tuple[float, bool] | None:
    """Value of a sampled curve at f: (value, estimated?). None outside the sampled span."""
    if not freqs or f < freqs[0] or f > freqs[-1]:
        return None
    i = bisect_left(freqs, f)
    if i < len(freqs) and freqs[i] == f:
        return mags[i], False
    f0, f1, m0, m1 = freqs[i - 1], freqs[i], mags[i - 1], mags[i]
    return m0 + (m1 - m0) * (f - f0) / (f1 - f0), True


def difference_curve(base: list[tuple[float, float]], target: list[tuple[float, float]]) -> list[DifferencePoint]:
    """target - base at every frequency either revision sampled, within the span both cover."""
    bf, bm = [p[0] for p in base], [p[1] for p in base]
    tf, tm = [p[0] for p in target], [p[1] for p in target]
    out = []
    for f in sorted(set(bf) | set(tf)):
        b, t = value_at(bf, bm, f), value_at(tf, tm, f)
        if b is None or t is None:
            continue
        out.append(DifferencePoint(f, round(t[0] - b[0], 9), b[1] or t[1]))
    return out


def largest_changes(points: list[DifferencePoint]) -> tuple[DifferencePoint | None, DifferencePoint | None]:
    """(largest decrease, largest increase) among frequencies sampled in BOTH revisions.

    Estimated points are left out on purpose: a headline number should rest on two real samples.
    """
    common = [p for p in points if not p.interpolated]
    decreases = [p for p in common if p.delta_mm < 0]
    increases = [p for p in common if p.delta_mm > 0]
    return (min(decreases, key=lambda p: p.delta_mm) if decreases else None,
            max(increases, key=lambda p: p.delta_mm) if increases else None)
