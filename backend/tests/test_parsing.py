import pytest

from app.parsing import CsvValidationError, parse_frequency_csv

GOOD = b"Frequency [Hz],Magnitude [mm]\n5.0,2.1\n37.6,19.9\n200,0.5\n"


def problems_of(raw: bytes) -> str:
    with pytest.raises(CsvValidationError) as info:
        parse_frequency_csv(raw)
    return " | ".join(info.value.problems)


def test_valid_file_is_parsed():
    curve = parse_frequency_csv(GOOD)
    assert curve.frequencies_hz == [5.0, 37.6, 200.0]
    assert curve.magnitudes_mm == [2.1, 19.9, 0.5]
    assert curve.warnings == []


def test_byte_order_mark_blank_lines_and_crlf_are_tolerated():
    raw = b"\xef\xbb\xbfFrequency [Hz],Magnitude [mm]\r\n5,1\r\n\r\n10,2\r\n"
    assert parse_frequency_csv(raw).frequencies_hz == [5.0, 10.0]


def test_header_spacing_and_case_are_tolerated():
    assert parse_frequency_csv(b"frequency [HZ] , Magnitude[mm]\n1,1\n2,2\n").magnitudes_mm == [1.0, 2.0]


def test_wrong_unit_is_rejected_not_converted():
    text = problems_of(b"Frequency [Hz],Magnitude [m]\n5,0.002\n10,0.003\n")
    assert "[m]" in text and "expected [mm]" in text


def test_wrong_column_count_in_header():
    assert "expected 2" in problems_of(b"Frequency [Hz],Magnitude [mm],Phase [deg]\n1,2,3\n")


def test_header_without_units():
    assert "square brackets" in problems_of(b"Frequency,Magnitude\n1,2\n3,4\n")


def test_bad_values_report_their_line_numbers():
    text = problems_of(b"Frequency [Hz],Magnitude [mm]\n5,1\nabc,2\n10,\n")
    assert "Line 3: frequency 'abc'" in text
    assert "Line 4: magnitude ''" in text


def test_nan_and_infinity_are_rejected():
    text = problems_of(b"Frequency [Hz],Magnitude [mm]\n5,nan\n10,inf\n")
    assert "Line 2" in text and "Line 3" in text


def test_negative_values_are_rejected():
    text = problems_of(b"Frequency [Hz],Magnitude [mm]\n-5,1\n10,-2\n")
    assert "negative frequency" in text and "negative magnitude" in text


def test_row_with_wrong_number_of_values():
    assert "expected 2 values, found 3" in problems_of(b"Frequency [Hz],Magnitude [mm]\n5,1,9\n10,2\n")


def test_duplicate_frequencies_are_rejected():
    assert "37.6 Hz" in problems_of(b"Frequency [Hz],Magnitude [mm]\n37.6,1\n37.6,2\n40,1\n")


def test_unsorted_rows_are_sorted_with_a_warning():
    curve = parse_frequency_csv(b"Frequency [Hz],Magnitude [mm]\n50,1\n10,2\n30,3\n")
    assert curve.frequencies_hz == [10.0, 30.0, 50.0]
    assert curve.magnitudes_mm == [2.0, 3.0, 1.0]
    assert curve.warnings


@pytest.mark.parametrize("raw, expected", [
    (b"", "empty"),
    (b"Frequency [Hz],Magnitude [mm]\n", "0 data row"),
    (b"Frequency [Hz],Magnitude [mm]\n5,1\n", "1 data row"),
    (b"\xff\xfe\x00bad", "UTF-8"),
])
def test_empty_or_unreadable_files(raw, expected):
    assert expected in problems_of(raw)


def test_problem_list_is_capped():
    rows = "".join(f"x{i},1\n" for i in range(25))
    with pytest.raises(CsvValidationError) as info:
        parse_frequency_csv(("Frequency [Hz],Magnitude [mm]\n" + rows).encode())
    assert len(info.value.problems) == 11
    assert "15 more" in info.value.problems[-1]
