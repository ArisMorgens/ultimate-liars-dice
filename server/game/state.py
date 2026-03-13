import random
from server.profiles.profile_manager import ProfileManager
from server.game.rules import count_dice_for_value, validate_bid, validate_wild_bid
import os

class GameState:
    def __init__(self):
        BASE_DIR = os.path.dirname(os.path.abspath(__file__))
        self.profile_manager = ProfileManager(os.path.join(BASE_DIR, "..", "profiles"))
        self.players = []   # list of profile names
        self.token_to_profile = {}  # persistent token -> profile name
        self.token_to_sid = {}  # persistent token -> current SID
        self.sid_to_token = {}  # current SID -> persistent token
        self.profile_to_token = {}  # profile name -> token (for quick lookup)
        self.dice = {}
        self.ready = set()  # set of tokens that are ready
        self.current_turn = 0
        self.current_bid = None  # (count, value, bidder_token)
        self.started = False
        self.game_over = False
        self.winner_token = None
        self.countdown_active = False
        self.settings = {"joker_star": True, "bidding_mode": "standard", "gatling": False}
        self.connected_tokens = set()  # currently online tokens
        self.token_dice_count = {}
        self.last_round_result = None
        self.phase = "lobby"
        self.rolled_tokens = set()
        self.rematch_votes = set()
        self.all_game_players = []  # Track all players who were in the game (for rematch voting)
        self.spectators = []  # Tokens of players who joined while a game was in progress
        self.token_dice_theme = {}  # token -> dice theme
        self.token_last_bid = {}  # token -> (count, value) - track each player's last bid
        self.bids_made_this_round = set()  # token -> tokens that have bid in current round
        self.mode_votes = {}  # token -> "standard" | "increase_count_only"
        self.gatling_votes = {}  # token -> True | False
        self.browsing_sids = set()  # SIDs on the profile selection screen (not yet joined)

    def tally_votes(self):
        """Reset settings to defaults (used when vote dicts are empty, e.g. after rematch)."""
        self.settings["bidding_mode"] = "standard"
        self.settings["gatling"] = False

    def resolve_votes(self):
        """Probabilistically decide settings from current votes and apply them."""
        standard = sum(1 for v in self.mode_votes.values() if v == "standard")
        count_only = sum(1 for v in self.mode_votes.values() if v == "increase_count_only")
        mode_total = standard + count_only
        standard_prob = (standard / mode_total) if mode_total > 0 else 0.5
        self.settings["bidding_mode"] = "standard" if random.random() < standard_prob else "increase_count_only"

        gatling_on = sum(1 for v in self.gatling_votes.values() if v is True)
        gatling_off = sum(1 for v in self.gatling_votes.values() if v is False)
        gatling_total = gatling_on + gatling_off
        on_prob = (gatling_on / gatling_total) if gatling_total > 0 else 0.5
        self.settings["gatling"] = random.random() < on_prob

    def get_available_profiles(self):
        return self.profile_manager.get_available_profiles()
    
    def get_profile_name(self, token):
        """Get profile name from token"""
        return self.token_to_profile.get(token, "Unknown")

    def assign_profile(self, profile_name, token, sid):
        """Assign a profile to a token, updating SID"""
        if profile_name in self.profile_to_token:
            # Profile already taken
            return False
        
        success = self.profile_manager.assign_profile(profile_name, sid)
        if not success:
            return False
        
        self.token_to_profile[token] = profile_name
        self.profile_to_token[profile_name] = token
        self.token_to_sid[token] = sid
        self.sid_to_token[sid] = token
        return True

    def update_sid(self, token, new_sid):
        """Update SID for a token (e.g., on reconnect)"""
        old_sid = self.token_to_sid.get(token)
        if old_sid:
            self.sid_to_token.pop(old_sid, None)
        self.token_to_sid[token] = new_sid
        self.sid_to_token[new_sid] = token

    def release_profile(self, token):
        profile = self.token_to_profile.get(token)
        if profile:
            sid = self.token_to_sid.get(token)
            self.profile_manager.release_profile(sid)
            del self.token_to_profile[token]
            del self.profile_to_token[profile]
        if token in self.token_to_sid:
            sid = self.token_to_sid.pop(token)
            self.sid_to_token.pop(sid, None)

    def create_guest_profile(self):
        return self.profile_manager.create_guest_profile()
    
    def all_ready(self):
        return len(self.players) > 1 and len(self.ready) == len(self.players)

    def reset_countdown(self):
        self.countdown_active = False

    def add_player(self, token):
        if token not in self.players:
            self.players.append(token)
        self.connected_tokens.add(token)

    def remove_player(self, token):
        self.connected_tokens.discard(token)

    def roll_dice(self, token, n=5):
        profile = self.token_to_profile.get(token)
        if profile:
            # Only roll for this specific profile
            count = self.token_dice_count.get(token, n)
            if count <= 0:
                self.dice[profile] = []
            else:
                self.dice[profile] = [random.randint(1, 6) for _ in range(count)]

    def roll_all_dice(self):
        for token in self.players:
            self.roll_dice(token)

    def set_ready(self, token):
        self.ready.add(token)

    def start_game(self):
        random.shuffle(self.players)
        self.current_turn = 0
        self.started = True
        self.game_over = False
        self.winner_token = None
        self.current_bid = None
        self.token_last_bid = {}
        self.phase = "roll"
        self.rolled_tokens = set()
        self.bids_made_this_round = set()  # Clear bids for new round
        self.all_game_players = list(self.players)  # Save all players for rematch voting
        for token in self.players:
            if token not in self.token_dice_count:
                self.token_dice_count[token] = 5
        for token in self.players:
            profile = self.token_to_profile.get(token)
            if profile:
                self.dice[profile] = []

    def get_current_player(self):
        if not self.players or not self.started:
            return None
        return self.players[self.current_turn]

    def advance_turn(self):
        if not self.players:
            return
        self.current_turn = (self.current_turn + 1) % len(self.players)

    def get_next_turn_index(self):
        """Get the index of the next player in turn order."""
        if not self.players:
            return 0
        return (self.current_turn + 1) % len(self.players)

    def place_bid(self, token, count, value):
        """
        Place a bid according to selected bidding mode.
        """
        if self.phase != "bidding":
            return False, "Bidding is not active"

        # Check if it's the player's turn
        current_token = self.get_current_player()
        if token != current_token:
            return False, "Not your turn!"

        if self.game_over:
            return False, "Game is over"

        if count <= 0:
            return False, "Bid count must be at least 1"

        current_bid = None if self.current_bid is None else (self.current_bid[0], self.current_bid[1])
        
        # If joker_star is enabled AND we're bidding with a star (value=6), use wild bidding validation
        # Otherwise, use standard bidding validation based on bidding_mode
        if self.settings["joker_star"] and value == 6:
            is_valid, message = validate_wild_bid(current_bid, (count, value))
        else:
            is_valid, message = validate_bid(current_bid, (count, value), self.settings["bidding_mode"])
        
        if not is_valid:
            return False, message

        self.current_bid = (count, value, token)
        self.token_last_bid[token] = (count, value)  # Track this player's last bid
        self.bids_made_this_round.add(token)  # Track that this player has bid this round
        return True, message

    def remove_player(self, token):
        if token in self.players:
            index = self.players.index(token)
            self.players.remove(token)
            if self.current_turn >= len(self.players):
                self.current_turn = 0
            elif index <= self.current_turn and self.current_turn > 0:
                self.current_turn -= 1
        profile = self.token_to_profile.get(token)
        if profile and profile in self.dice:
            del self.dice[profile]
        self.ready.discard(token)
        self.connected_tokens.discard(token)
        self.rematch_votes.discard(token)

    def reset_for_rematch(self):
        """Reset game state back to lobby, keeping players but clearing all game data"""
        # Restore all players who were in the game (re-add eliminated players)
        if self.all_game_players:
            self.players = list(self.all_game_players)
            # Mark all restored players as connected (they all voted, so they're online)
            for token in self.players:
                self.connected_tokens.add(token)
        
        self.started = False
        self.game_over = False
        self.winner_token = None
        self.current_bid = None
        self.token_last_bid = {}
        self.phase = "lobby"
        self.rolled_tokens = set()
        self.ready = set()  # Clear ready status - players must ready up again
        self.countdown_active = False
        self.pending_losses = {}  # Clear any pending losses
        self.current_turn = 0
        self.last_round_result = None
        # Reset dice counts for all players
        for token in self.players:
            self.token_dice_count[token] = 5
            profile = self.token_to_profile.get(token)
            if profile:
                self.dice[profile] = []
        self.rematch_votes = set()  # Clear rematch votes
        self.all_game_players = []  # Clear the game players list
        # Move spectators into the lobby so they play in the next game
        for token in self.spectators:
            if token not in self.players:
                self.players.append(token)
                self.connected_tokens.add(token)
                self.token_dice_count[token] = 5
                profile = self.token_to_profile.get(token)
                if profile:
                    self.dice[profile] = []
        self.spectators = []
        # Keep mode_votes and gatling_votes so players' selections persist into the next lobby

    def resolve_challenge(self, challenger_token):
        if self.current_bid is None:
            return False, "No active bid to challenge", None

        if self.game_over:
            return False, "Game is over", None

        count, value, bidder_token = self.current_bid
        actual = count_dice_for_value(self.dice, value, self.settings["joker_star"])
        bid_success = actual >= count
        loss_map = {}
        eliminated = []

        if actual == count:
            if self.settings.get("gatling", False):
                for token in list(self.players):
                    if token == bidder_token:
                        continue
                    loss_map[token] = loss_map.get(token, 0) + 1
            else:
                loss_map[challenger_token] = loss_map.get(challenger_token, 0) + 1
            winner_token = bidder_token
        else:
            loss_count = abs(actual - count)
            if bid_success:
                loser_token = challenger_token
                winner_token = bidder_token
            else:
                loser_token = bidder_token
                winner_token = challenger_token
            if loss_count > 0:
                loss_map[loser_token] = loss_map.get(loser_token, 0) + loss_count

        # Apply losses to token_dice_count immediately
        for token in loss_map:
            self.token_dice_count[token] = max(0, self.token_dice_count.get(token, 0) - loss_map[token])
            if self.token_dice_count[token] == 0:
                eliminated.append(token)
                self.remove_player(token)
        
        # Check if game will be over after losses are applied
        remaining_players = [t for t in self.players if self.token_dice_count.get(t, 0) > 0]
        if len(remaining_players) <= 1:
            self.game_over = True
            self.winner_token = remaining_players[0] if remaining_players else self.players[0]
            result = {
                "bid": {"count": count, "value": value},
                "actual": actual,
                "bidder": bidder_token,
                "challenger": challenger_token,
                "loss_map": loss_map,
                "winner": self.winner_token,
                "eliminated": eliminated
            }
            self.last_round_result = result
            return True, "Game over", result

        self.current_bid = None
        self.phase = "roll"
        self.rolled_tokens = set()
        self.bids_made_this_round = set()  # Clear bids for new round
        self.current_turn = self.get_next_turn_index()
        # Don't clear dice yet - they'll be removed when players roll

        result = {
            "bid": {"count": count, "value": value},
            "actual": actual,
            "bidder": bidder_token,
            "challenger": challenger_token,
            "loss_map": loss_map,
            "winner": winner_token,
            "eliminated": eliminated
        }
        self.last_round_result = result
        return True, "Challenge resolved", result

    def get_active_tokens(self):
        return [t for t in self.players if self.token_dice_count.get(t, 0) > 0]

    def mark_rolled(self, token):
        self.rolled_tokens.add(token)

    def all_active_rolled(self):
        active = set(self.get_active_tokens())
        return active.issubset(self.rolled_tokens) and len(active) > 0

    def build_player_state(self, token):
        current_token = self.get_current_player()
        current_profile = self.get_profile_name(current_token) if current_token else None
        bidder_name = None
        if self.current_bid:
            _, _, bidder_token = self.current_bid
            bidder_name = self.get_profile_name(bidder_token)

        your_profile = self.get_profile_name(token)
        your_dice = self.dice.get(your_profile, [])

        has_rolled = token in self.rolled_tokens
        
        # Include all game players (active and eliminated) so eliminated players can watch the game
        # During gameplay, show all players including eliminated ones
        display_tokens = self.all_game_players if self.all_game_players else self.players
        

        # Build profile images mapping, including custom names
        profile_images = {}
        all_profiles = self.profile_manager.standard_profiles + self.profile_manager.guest_profiles
        for p in all_profiles:
            if p.image:
                profile_images[p.name] = f"/profile_image/{p.name}"
        # Add custom names (if any) using their base profile
        if hasattr(self, "custom_profile_base"):
            for custom_name, base_name in self.custom_profile_base.items():
                profile_images[custom_name] = f"/profile_image/{base_name}"
        
        # Build player last bids mapping
        player_last_bids = {}
        for t in display_tokens:
            if t in self.token_last_bid:
                count, value = self.token_last_bid[t]
                player_last_bids[self.get_profile_name(t)] = {"count": count, "value": value}
        
        return {
            "players": [self.get_profile_name(t) for t in self.players],
            "all_players": [self.get_profile_name(t) for t in display_tokens],
            "dice_counts": {self.get_profile_name(t): self.token_dice_count.get(t, 0) for t in display_tokens},
            "dice_themes": {self.get_profile_name(t): self.token_dice_theme.get(t, "default") for t in display_tokens},
            "profile_images": profile_images,
            "player_last_bids": player_last_bids,
            "your_dice": your_dice,
            "current_turn": current_profile,
            "current_bid": None if self.current_bid is None else {
                "count": self.current_bid[0],
                "value": self.current_bid[1],
                "bidder": bidder_name
            },
            "started": self.started,
            "game_over": self.game_over,
            "winner": self.get_profile_name(self.winner_token) if self.winner_token else None,
            "bidding_mode": self.settings["bidding_mode"],
            "joker_star": self.settings["joker_star"],
            "gatling": self.settings["gatling"],
            "phase": self.phase,
            "has_rolled": has_rolled,
            "has_bid_this_round": token in self.bids_made_this_round,
            "spectators": [self.get_profile_name(t) for t in self.spectators],
            "is_spectator": token in self.spectators,
        }
