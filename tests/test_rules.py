import pytest
from server.game.rules import get_wild_bidding_sequence, validate_wild_bid


def test_wild_sequence_contains_expected_order():
    sequence = get_wild_bidding_sequence()
    expected = [
        (1, False),
        (1, True),
        (2, False),
        (3, False),
        (2, True),
        (4, False),
        (5, False),
        (3, True),
    ]
    assert sequence[:8] == expected


def test_wild_bid_first_can_be_any_valid_sequence_entry():
    is_valid, _ = validate_wild_bid(None, (4, 4))
    assert is_valid is True


def test_wild_bid_rejects_invalid_jump():
    is_valid, _ = validate_wild_bid((2, 6), (3, 3))
    assert is_valid is False


def test_wild_bid_accepts_next_valid_after_star():
    is_valid, _ = validate_wild_bid((2, 6), (4, 4))
    assert is_valid is True
