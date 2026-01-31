import random
from profiles.profile_manager import ProfileManager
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
        self.current_bid = None
        self.started = False
        self.lobby_creator_token = None  # token of lobby creator
        self.countdown_active = False
        self.settings = {"joker_star": True, "bidding_mode": "standard"}
        self.connected_tokens = set()  # currently online tokens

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
        
        success = self.profile_manager.assign_profile(profile_name, None)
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
            del self.sid_to_token[old_sid]
        self.token_to_sid[token] = new_sid
        self.sid_to_token[new_sid] = token

    def release_profile(self, token):
        profile = self.token_to_profile.get(token)
        if profile:
            self.profile_manager.release_profile(None)
            del self.token_to_profile[token]
            del self.profile_to_token[profile]
        if token in self.token_to_sid:
            del self.token_to_sid[token]

    def create_guest_profile(self):
        return self.profile_manager.create_guest_profile()
    
    def set_lobby_creator(self, token):
        if self.lobby_creator_token is None:
            self.lobby_creator_token = token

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
            self.dice[profile] = [random.randint(1, 6) for _ in range(n)]

    def roll_all_dice(self):
        for token in self.players:
            self.roll_dice(token)

    def set_ready(self, token):
        self.ready.add(token)

    def start_game(self):
        random.shuffle(self.players)
        self.current_turn = 0
        self.started = True
        self.roll_all_dice()

    def get_current_player(self):
        if not self.players or not self.started:
            return None
        return self.players[self.current_turn]

    def advance_turn(self):
        if not self.players:
            return
        self.current_turn = (self.current_turn + 1) % len(self.players)

    def place_bid(self, token, count, value):
        """
        Place a bid according to selected bidding mode.
        """
        # Check if it's the player's turn
        current_token = self.get_current_player()
        if token != current_token:
            return False, "Not your turn!"

        # Validate value
        if value < 1 or value > 6:
            return False, "Invalid dice value"

        # First bid
        if self.current_bid is None:
            self.current_bid = (count, value)
            return True, "Bid accepted"

        prev_count, prev_value = self.current_bid

        if self.settings["bidding_mode"] == "increase_count_only":
            # Can only increase count
            if count <= prev_count:
                return False, "Bid must increase number of dice"
            # value cannot decrease or increase limit doesn't matter
        else:  # standard mode
            # Either count increases OR count same & value increases
            if count < prev_count or (count == prev_count and value <= prev_value):
                return False, "Bid must increase"

        self.current_bid = (count, value)
        return True, "Bid accepted"
