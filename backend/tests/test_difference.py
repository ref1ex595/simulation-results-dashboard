"""Difference curve between revisions, peak neighbours and part pictures."""

import hashlib

import pytest

from app.difference import difference_curve, largest_changes, value_at

from conftest import FAILING, PASSING


# --- pure difference functions ---

def test_same_grid_has_no_estimates():
    base = [(5, 1.0), (10, 4.0), (20, 2.0)]
    target = [(5, 1.5), (10, 3.0), (20, 2.0)]
    points = difference_curve(base, target)
    assert [(p.frequency_hz, p.delta_mm, p.interpolated) for p in points] == [
        (5, 0.5, False), (10, -1.0, False), (20, 0.0, False)]


def test_frequency_only_in_one_revision_is_estimated_on_a_straight_line():
    base = [(5, 1.0), (10, 3.0), (20, 1.0)]
    target = [(5, 1.0), (12, 5.0), (20, 1.0)]
    points = {p.frequency_hz: p for p in difference_curve(base, target)}
    # target at 10 Hz: between (5, 1.0) and (12, 5.0) -> 1.0 + 4.0 * 5/7
    assert points[10].interpolated and points[10].delta_mm == pytest.approx(1.0 + 4.0 * 5 / 7 - 3.0)
    # base at 12 Hz: between (10, 3.0) and (20, 1.0) -> 3.0 - 2.0 * 0.2 = 2.6
    assert points[12].interpolated and points[12].delta_mm == pytest.approx(5.0 - 2.6)
    assert not points[5].interpolated and not points[20].interpolated


def test_nothing_is_extrapolated_outside_the_span_both_cover():
    base = [(5, 1.0), (50, 1.0)]
    target = [(10, 2.0), (200, 2.0)]
    assert [p.frequency_hz for p in difference_curve(base, target)] == [10, 50]
    assert value_at([5, 50], [1.0, 1.0], 60) is None


def test_largest_changes_use_only_frequencies_sampled_in_both():
    base = [(5, 1.0), (10, 9.0), (20, 1.0)]
    target = [(5, 1.0), (12, 30.0), (20, 1.0)]  # the big jump is only at estimated points
    decrease, increase = largest_changes(difference_curve(base, target))
    assert decrease is None and increase is None
    decrease, increase = largest_changes(difference_curve([(5, 4.0), (10, 1.0)], [(5, 1.0), (10, 2.0)]))
    assert (decrease.frequency_hz, decrease.delta_mm) == (5, -3.0)
    assert (increase.frequency_hz, increase.delta_mm) == (10, 1.0)


# --- through the API ---

def test_compare_returns_difference_and_largest_decrease(inputs, client):
    inputs.write("rev1", "Bracket", FAILING)
    inputs.write("rev2", "Bracket", PASSING)
    client.post("/api/import")
    c = client.get("/api/projects/Bracket/compare", params={"base": "rev1", "target": "rev2"}).json()
    assert len(c["difference"]) == len(FAILING)
    assert all(not p["interpolated"] for p in c["difference"])
    assert c["largest_decrease"] == {"frequency_hz": 38.0, "delta_mm": -5.0, "interpolated": False}
    assert c["largest_increase"] is None


def test_compare_on_different_grids_flags_estimates_and_reads_changes_only_at_shared_samples(inputs, client):
    inputs.write("rev1", "Bracket", FAILING)  # has 38 Hz, not 36 or 40
    inputs.write("rev2", "Bracket", [(5, 1.0), (30, 4.0), (36, 10.0), (40, 12.0), (45, 3.0), (60, 1.0), (200, 0.5)])
    client.post("/api/import")
    c = client.get("/api/projects/Bracket/compare", params={"base": "rev1", "target": "rev2"}).json()
    assert [p["frequency_hz"] for p in c["difference"]] == [5, 30, 36, 38, 40, 45, 60, 200]
    assert {p["frequency_hz"] for p in c["difference"] if p["interpolated"]} == {36, 38, 40}
    at_38 = next(p for p in c["difference"] if p["frequency_hz"] == 38)
    assert at_38["delta_mm"] == pytest.approx(11.0 - 19.0)  # rev2 estimated halfway between 10 and 12
    # Every shared sample is unchanged; the big drops exist only at estimated points, so none is reported.
    assert c["largest_decrease"] is None and c["largest_increase"] is None
    assert c["note"]


def test_result_detail_names_the_samples_either_side_of_the_peak(inputs, client):
    inputs.write("rev1", "Bracket", FAILING)
    client.post("/api/import")
    r = client.get("/api/projects/Bracket/revisions/rev1").json()
    assert (r["peak_frequency_hz"], r["peak_neighbour_below_hz"], r["peak_neighbour_above_hz"]) == (38.0, 30.0, 45.0)
    expected = hashlib.sha256((inputs.path / "rev1" / "Bracket.csv").read_bytes()).hexdigest()
    assert r["sha256"] == expected


def test_part_picture_is_served_only_for_known_projects(inputs, client):
    inputs.write("rev1", "Bracket", FAILING)
    inputs.write("rev1", "Lens", PASSING)
    (inputs.path / "Bracket.png").write_bytes(b"\x89PNG\r\n\x1a\nfake")
    client.post("/api/import")
    projects = {p["name"]: p for p in client.get("/api/projects").json()}
    assert projects["Bracket"]["image_url"] == "/api/projects/Bracket/image"
    assert projects["Lens"]["image_url"] is None
    image = client.get("/api/projects/Bracket/image")
    assert image.status_code == 200 and image.headers["content-type"] == "image/png"
    assert client.get("/api/projects/Lens/image").status_code == 404
    assert client.get("/api/projects/Unknown/image").status_code == 404
    # A crafted name cannot reach another file.
    assert client.get("/api/projects/..%2F..%2Fsecret/image").status_code == 404
