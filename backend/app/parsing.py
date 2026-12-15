"""Reading and validating one frequency-response CSV.

This module knows nothing about the database or the web API: it turns raw bytes
into a clean curve, or raises CsvValidationError listing every problem found, so
an engineer can fix the file in one go instead of one error at a time.
"""

from __future__ import annotations

import csv
import io
import math
import re
from dataclasses import dataclass, field

# (quantity, unit) expected in each column
EXPECTED_COLUMNS = (("frequency", "hz"), ("magnitude", "mm"))
EXPECTED_HEADER_TEXT = "Frequency [Hz],Magnitude [mm]"
MAX_REPORTED_PROBLEMS = 10

_HEADER_CELL = re.compile(r"^\s*(?P<name>[^\[]*?)\s*\[\s*(?P<unit>[^\]]*?)\s*\]\s*$")


class CsvValidationError(Exception):
    """The file cannot be used. `problems` is a list of human-readable reasons."""

    def __init__(self, problems: list[str]):
        self.problems = problems
        super().__init__("; ".join(problems))


@dataclass
class ParsedCurve:
    frequencies_hz: list[float]
    magnitudes_mm: list[float]
    warnings: list[str] = field(default_factory=list)


def _check_header(cells: list[str]) -> list[str]:
    problems: list[str] = []
    if len(cells) != len(EXPECTED_COLUMNS):
        return [f"Header has {len(cells)} column(s), expected 2: '{EXPECTED_HEADER_TEXT}'"]
    for position, (cell, (want_name, want_unit)) in enumerate(zip(cells, EXPECTED_COLUMNS), start=1):
        match = _HEADER_CELL.match(cell)
        if not match:
            problems.append(
                f"Header column {position} is '{cell.strip()}', expected '{want_name.capitalize()} [{want_unit}]' "
                "(name with unit in square brackets)"
            )
            continue
        name, unit = match["name"].lower(), match["unit"].lower()
        if name != want_name:
            problems.append(f"Header column {position} is '{match['name']}', expected '{want_name.capitalize()}'")
        elif unit != want_unit:
            # Wrong unit is "incompatible data": converting silently could hide a real mistake upstream.
            problems.append(
                f"Column '{match['name']}' is in [{match['unit']}], expected [{want_unit}]; "
                "the file is not converted automatically"
            )
    return problems


def _to_float(text: str) -> float | None:
    try:
        value = float(text.strip())
    except ValueError:
        return None
    return value if math.isfinite(value) else None


def parse_frequency_csv(raw: bytes) -> ParsedCurve:
    """Validate and parse a 'Frequency [Hz],Magnitude [mm]' CSV."""
    try:
        text = raw.decode("utf-8-sig")  # -sig: tolerate a byte-order mark written by Excel
    except UnicodeDecodeError:
        raise CsvValidationError(["File is not readable UTF-8 text"]) from None

    # Keep the real line numbers so error messages point at the right line.
    lines = [(number, row) for number, row in enumerate(csv.reader(io.StringIO(text)), start=1)
             if any(cell.strip() for cell in row)]
    if not lines:
        raise CsvValidationError(["File is empty"])

    header_line, header = lines[0]
    problems = _check_header(header)
    if problems:
        raise CsvValidationError(problems)

    points: list[tuple[float, float]] = []
    for number, row in lines[1:]:
        if len(row) != 2:
            problems.append(f"Line {number}: expected 2 values, found {len(row)}")
            continue
        freq, mag = _to_float(row[0]), _to_float(row[1])
        if freq is None:
            problems.append(f"Line {number}: frequency '{row[0].strip()}' is not a finite number")
        if mag is None:
            problems.append(f"Line {number}: magnitude '{row[1].strip()}' is not a finite number")
        if freq is None or mag is None:
            continue
        if freq < 0:
            problems.append(f"Line {number}: negative frequency {freq:g} Hz")
        if mag < 0:
            problems.append(f"Line {number}: negative magnitude {mag:g} mm (a displacement amplitude cannot be negative)")
        points.append((freq, mag))

    if not problems:
        seen: dict[float, int] = {}
        for freq, _ in points:
            seen[freq] = seen.get(freq, 0) + 1
        duplicates = sorted(f for f, count in seen.items() if count > 1)
        if duplicates:
            problems.append(
                "Duplicate frequencies (ambiguous which value is right): "
                + ", ".join(f"{f:g} Hz" for f in duplicates)
            )
        if len(points) < 2:
            problems.append(f"Only {len(points)} data row(s); at least 2 are needed to show a response curve")

    if problems:
        shown = problems[:MAX_REPORTED_PROBLEMS]
        if len(problems) > MAX_REPORTED_PROBLEMS:
            shown.append(f"... and {len(problems) - MAX_REPORTED_PROBLEMS} more problem(s)")
        raise CsvValidationError(shown)

    warnings: list[str] = []
    if any(a[0] > b[0] for a, b in zip(points, points[1:])):
        warnings.append("Rows were not in frequency order; they were sorted on import")
        points.sort(key=lambda p: p[0])

    return ParsedCurve(
        frequencies_hz=[f for f, _ in points],
        magnitudes_mm=[m for _, m in points],
        warnings=warnings,
    )
