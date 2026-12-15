import pytest

from app.assessment import Status, Trend, assess, trend
from app.config import Criterion


def run(points, criterion=Criterion()):
    return assess([p[0] for p in points], [p[1] for p in points], criterion)


def test_exactly_at_the_limit_passes():
    a = run([(10, 3.0), (40, 15.0), (100, 1.0)])
    assert a.status is Status.PASS
    assert a.margin_mm == 0.0


def test_just_above_the_limit_fails():
    a = run([(10, 3.0), (40, 15.01), (100, 1.0)])
    assert a.status is Status.FAIL
    assert a.peak_magnitude_mm == 15.01 and a.peak_frequency_hz == 40
    assert a.margin_mm == pytest.approx(-0.01)
    assert a.exceedance_count == 1


def test_sample_exactly_at_50_hz_is_assessed():
    assert run([(10, 3.0), (50.0, 16.0), (100, 1.0)]).status is Status.FAIL


def test_peak_above_50_hz_does_not_affect_result():
    a = run([(10, 3.0), (49.9, 14.0), (50.1, 99.0), (200, 1.0)])
    assert a.status is Status.PASS
    assert a.peak_magnitude_mm == 14.0
    # ...but it is still reported as context
    assert a.overall_peak_magnitude_mm == 99.0 and a.overall_peak_frequency_hz == 50.1


def test_tie_reports_the_lowest_frequency():
    a = run([(10, 16.0), (40, 16.0), (100, 1.0)])
    assert a.peak_frequency_hz == 10


def test_unsorted_input_gives_the_same_answer():
    a = run([(100, 1.0), (40, 18.0), (10, 3.0)])
    assert (a.status, a.peak_frequency_hz) == (Status.FAIL, 40)


def test_data_stopping_before_50_hz_cannot_pass():
    a = run([(5, 1.0), (30, 4.0), (45, 2.0)])
    assert a.status is Status.INCONCLUSIVE
    assert "stops at 45" in a.reason


def test_data_stopping_early_can_still_fail():
    assert run([(5, 1.0), (30, 20.0), (45, 2.0)]).status is Status.FAIL


def test_no_samples_in_range_is_inconclusive():
    a = run([(60, 1.0), (200, 30.0)])
    assert a.status is Status.INCONCLUSIVE
    assert a.peak_magnitude_mm is None and a.margin_mm is None


def test_custom_criterion_is_respected():
    a = run([(10, 3.0), (40, 12.0), (100, 1.0)], Criterion(limit_mm=10, range_max_hz=50))
    assert a.status is Status.FAIL and a.limit_mm == 10


def test_reason_states_values_units_and_range():
    reason = run([(10, 3.0), (37.6, 19.9), (100, 1.0)]).reason
    for part in ("19.9 mm", "37.6 Hz", "15 mm", "0-50 Hz"):
        assert part in reason


@pytest.mark.parametrize("before, after, expected", [
    (19.9, 13.8, Trend.IMPROVED),
    (19.9, 22.0, Trend.DEGRADED),
    (14.9, 14.9, Trend.UNCHANGED),
    (14.9, 14.94, Trend.UNCHANGED),   # inside the 0.05 mm tolerance
    (None, 14.0, Trend.NOT_COMPARABLE),
])
def test_trend(before, after, expected):
    assert trend(before, after) is expected


def test_mismatched_lists_raise():
    with pytest.raises(ValueError):
        assess([1, 2], [1])
