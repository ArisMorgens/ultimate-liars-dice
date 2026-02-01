import pytest
from server.game.state import GameState


def setup_game():
    game = GameState()
    game.players = ["t1", "t2", "t3"]
    game.token_to_profile = {"t1": "A", "t2": "B", "t3": "C"}
    game.profile_to_token = {"A": "t1", "B": "t2", "C": "t3"}
    game.token_dice_count = {"t1": 5, "t2": 5, "t3": 5}
    game.started = True
    game.phase = "bidding"
    game.current_turn = 0
    return game


def test_gatling_exact_bid_all_lose_except_bidder():
    game = setup_game()
    game.settings["gatling"] = True
    game.dice = {
        "A": [1, 2, 3, 4, 5],
        "B": [1, 2, 3, 4, 5],
        "C": [2, 2, 3, 4, 5],
    }
    game.current_bid = (2, 1, "t1")

    success, _, result = game.resolve_challenge("t2")
    assert success is True
    assert result["loss_map"] == {"t2": 1, "t3": 1}
    assert game.token_dice_count["t1"] == 5
    assert game.token_dice_count["t2"] == 4
    assert game.token_dice_count["t3"] == 4


def test_non_gatling_exact_bid_challenger_loses_one():
    game = setup_game()
    game.settings["gatling"] = False
    game.dice = {
        "A": [1, 2, 3, 4, 5],
        "B": [1, 2, 3, 4, 5],
        "C": [2, 2, 3, 4, 5],
    }
    game.current_bid = (2, 1, "t1")

    success, _, result = game.resolve_challenge("t2")
    assert success is True
    assert result["loss_map"] == {"t2": 1}
    assert game.token_dice_count["t2"] == 4
    assert game.token_dice_count["t3"] == 5


def test_loss_by_difference_applies():
    game = setup_game()
    game.settings["gatling"] = False
    game.dice = {
        "A": [2, 2, 2, 4, 5],
        "B": [2, 3, 4, 5, 1],
        "C": [2, 2, 3, 4, 5],
    }
    game.current_bid = (3, 2, "t1")

    success, _, result = game.resolve_challenge("t2")
    assert success is True
    assert result["loss_map"] == {"t2": 3}
    assert game.token_dice_count["t2"] == 2


def test_turn_advances_to_next_player_after_round():
    game = setup_game()
    game.settings["gatling"] = False
    game.dice = {
        "A": [1, 2, 3, 4, 5],
        "B": [1, 2, 3, 4, 5],
        "C": [2, 2, 3, 4, 5],
    }
    game.current_bid = (2, 1, "t1")

    success, _, _ = game.resolve_challenge("t2")
    assert success is True
    assert game.current_turn == 1
    assert game.phase == "roll"
