from flask import Flask, render_template, request, Response, send_file, make_response
from flask_socketio import SocketIO, emit
from flask_compress import Compress
import random
import os
import sys
import re

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.abspath(os.path.join(BASE_DIR, ".."))
if ROOT_DIR not in sys.path:
    sys.path.insert(0, ROOT_DIR)

DEFAULT_CELEBRATION_PATH = os.path.join(BASE_DIR, "static", "assets", "celebration", "default.mp4")

from server.game.state import GameState

app = Flask(__name__)
app.config['SEND_FILE_MAX_AGE_DEFAULT'] = 31536000  # cache static assets for 1 year
Compress(app)
socketio = SocketIO(app, cors_allowed_origins="*")

game = GameState()


@app.context_processor
def inject_vs():
    """Expose vs() to templates: appends file mtime as ?v=... for cache-busting."""
    def vs(filename):
        filepath = os.path.join(BASE_DIR, "static", filename)
        try:
            mtime = int(os.path.getmtime(filepath))
        except OSError:
            mtime = 0
        return f"/static/{filename}?v={mtime}"
    return {"vs": vs}


def get_available_dice_sets():
    dice_root = os.path.join(BASE_DIR, "static", "assets", "dice")
    if not os.path.isdir(dice_root):
        return ["default"]
    sets = [name for name in os.listdir(dice_root) if os.path.isdir(os.path.join(dice_root, name))]
    if "default" in sets:
        sets.remove("default")
        sets.insert(0, "default")
    return sets


def build_available_profiles_payload():
    profiles = []
    for p in game.profile_manager.standard_profiles:
        profiles.append({"name": p.name, "emoji": p.emoji or ""})
    return profiles


def emit_state_to_all():
    # Send state to all players in the game, including eliminated ones and spectators
    players_to_notify = game.all_game_players if game.all_game_players else game.players
    all_to_notify = list(players_to_notify) + [t for t in game.spectators if t not in players_to_notify]
    for token in all_to_notify:
        sid = game.token_to_sid.get(token)
        if not sid:
            continue
        socketio.emit("state", game.build_player_state(token), room=sid)


def emit_state_to_token(token):
    sid = game.token_to_sid.get(token)
    if not sid:
        return
    socketio.emit("state", game.build_player_state(token), room=sid)


def build_vote_update():
    """Build the vote_update payload broadcast to all lobby players.

    Probabilities are computed only from votes that were actually cast.
    With no votes the display defaults to 50 / 50.
    """
    standard  = sum(1 for v in game.mode_votes.values()    if v == "standard")
    count_only = sum(1 for v in game.mode_votes.values()   if v == "increase_count_only")
    gatling_on  = sum(1 for v in game.gatling_votes.values() if v is True)
    gatling_off = sum(1 for v in game.gatling_votes.values() if v is False)

    mode_total    = standard + count_only
    gatling_total = gatling_on + gatling_off

    std_pct = round(standard  / mode_total    * 100) if mode_total    > 0 else 50
    co_pct  = 100 - std_pct   if mode_total    > 0 else 50
    gon_pct = round(gatling_on / gatling_total * 100) if gatling_total > 0 else 50
    goff_pct = 100 - gon_pct  if gatling_total > 0 else 50

    votes_by_player = {}
    for t in game.players:
        profile = game.token_to_profile.get(t)
        if profile:
            votes_by_player[profile] = {
                "mode":    game.mode_votes.get(t),
                "gatling": game.gatling_votes.get(t),
            }

    return {
        "mode_probs":    {"standard": std_pct, "increase_count_only": co_pct},
        "mode_counts":   {"standard": standard, "increase_count_only": count_only},
        "gatling_probs": {"on": gon_pct, "off": goff_pct},
        "gatling_counts": {"on": gatling_on, "off": gatling_off},
        "votes_by_player": votes_by_player,
    }


# ----------------- Countdown logic -----------------
def check_start_countdown():
    if game.all_ready() and not game.countdown_active:
        game.countdown_active = True

        def countdown():
            remaining = 3
            while remaining > 0:
                if not game.countdown_active:
                    return
                if not game.all_ready():
                    game.countdown_active = False
                    socketio.emit("countdown_stopped", namespace="/")
                    return
                socketio.emit("countdown", {"remaining": remaining}, namespace="/")
                socketio.sleep(1)
                remaining -= 1

            # Start the game
            if not game.countdown_active or not game.all_ready():
                game.countdown_active = False
                socketio.emit("countdown_stopped", namespace="/")
                return

            game.resolve_votes()
            game.start_game()
            current_profile = game.token_to_profile.get(game.get_current_player(), None)
            socketio.emit("game_started", {
                "players": [game.token_to_profile.get(t, "Unknown") for t in game.players],
                "turn": current_profile,
                "bidding_mode": game.settings["bidding_mode"],
                "gatling": game.settings["gatling"]
            }, namespace="/")
            emit_state_to_all()

        socketio.start_background_task(countdown)

# ----------------- Routes -----------------
@app.route("/")
def index():
    return render_template("index.html")


@app.route("/profile_emotes/<profile_name>")
def profile_emotes(profile_name):
    """Return emotes for a given profile (profile-specific or default)."""
    # Resolve custom name → base profile name so emotes are loaded from the right folder
    base_name = getattr(game, "custom_profile_base", {}).get(profile_name, profile_name)
    custom_dir = os.path.join(BASE_DIR, "profiles", "custom", base_name)
    custom_emotes = os.path.join(custom_dir, "emotes.json")
    custom_index = os.path.join(custom_dir, "index.json")
    default_path = os.path.join(BASE_DIR, "static", "assets", "emotes", "index.json")
    emotes = {}
    try:
        if os.path.exists(custom_emotes):
            with open(custom_emotes, "r", encoding="utf-8") as f:
                import json

                emotes = json.load(f)
        elif os.path.exists(custom_index):
            with open(custom_index, "r", encoding="utf-8") as f:
                import json

                emotes = json.load(f)
        elif os.path.exists(default_path):
            with open(default_path, "r", encoding="utf-8") as f:
                import json

                emotes = json.load(f)
    except Exception:
        emotes = {}
    resp = make_response(emotes, 200)
    resp.headers["Cache-Control"] = "public, max-age=3600"
    return resp


def apply_svg_color(svg_content, color):
    updated, attr_replaced = re.subn(
        r'fill\s*=\s*"(#[0-9a-fA-F]{3,6}|white|currentColor)"',
        f'fill="{color}"',
        svg_content,
        flags=re.IGNORECASE,
    )
    updated, css_replaced = re.subn(
        r'fill\s*:\s*(#[0-9a-fA-F]{3,6}|white|currentColor)',
        f'fill:{color}',
        updated,
        flags=re.IGNORECASE,
    )
    if attr_replaced == 0 and css_replaced == 0:
        updated = re.sub(
            r"(</svg>)",
            f"<style>path,circle,rect,polygon,ellipse{{fill:{color};}}</style>\\1",
            updated,
            count=1,
            flags=re.IGNORECASE,
        )
    return updated

@app.route("/profile_image/<profile_name>")
def profile_image(profile_name):
    """Serve profile images"""
    # If custom_profile_base exists, use it for image lookup
    base_name = getattr(game, "custom_profile_base", {}).get(profile_name, profile_name)
    all_profiles = game.profile_manager.standard_profiles + game.profile_manager.guest_profiles
    for p in all_profiles:
        if p.name == base_name and p.image and os.path.exists(p.image):
            if p.image.lower().endswith(".svg"):
                with open(p.image, "r", encoding="utf-8") as f:
                    svg_content = f.read()
                if p.color:
                    svg_content = apply_svg_color(svg_content, p.color)
                return Response(svg_content, mimetype="image/svg+xml")
            return send_file(p.image, mimetype="image/png")
    # Return 404 if not found
    return "Profile image not found", 404


@app.route("/profile_celebration/<profile_name>")
def profile_celebration(profile_name):
    """Serve profile celebration videos (falls back to default)"""
    all_profiles = game.profile_manager.standard_profiles + game.profile_manager.guest_profiles
    for p in all_profiles:
        if p.name == profile_name and p.celebration and os.path.exists(p.celebration):
            return send_file(p.celebration, mimetype="video/mp4")
    if os.path.exists(DEFAULT_CELEBRATION_PATH):
        return send_file(DEFAULT_CELEBRATION_PATH, mimetype="video/mp4")
    return "Celebration video not found", 404


@app.route("/celebration_videos")
def list_celebration_videos():
    """List all celebration videos in the directory."""
    celebration_dir = os.path.join(BASE_DIR, "static", "assets", "celebration")
    if not os.path.exists(celebration_dir):
        return {"videos": []}, 200

    videos = [f for f in os.listdir(celebration_dir) if f.endswith(".mp4")]
    return {"videos": videos}, 200


# ----------------- Socket Events -----------------
@socketio.on("request_profiles")
def send_profiles():
    emit("available_profiles", {
        "profiles": build_available_profiles_payload(),
        "dice_sets": get_available_dice_sets()
    })
    # Also send current lobby occupants so the profile grid shows who's already picked
    player_states = []
    for t in game.players:
        player_profile = game.token_to_profile.get(t, "Unknown")
        is_connected = t in game.connected_tokens
        is_ready = t in game.ready
        status = []
        if not is_connected:
            status.append("disconnected")
        elif not game.started and is_ready:
            status.append("ready")
        elif not game.started and not is_ready:
            status.append("not ready")
        player_states.append({
            "name": player_profile,
            "connected": is_connected,
            "ready": is_ready,
            "status": " (" + ", ".join(status) + ")" if status else ""
        })
    base_profiles = getattr(game, "custom_profile_base", {})
    emit("player_states", {"players": player_states, "base_profiles": base_profiles})


@socketio.on("reconnect_with_token")
def reconnect_with_token(data):
    sid = request.sid
    token = data.get("token")
    if not token:
        emit("no_profile")
        return

    existing_profile = game.token_to_profile.get(token)
    if not existing_profile:
        emit("no_profile")
        return

    # Reconnection: update SID and restore state
    game.update_sid(token, sid)
    game.connected_tokens.add(token)

    emit("reconnect_state", {
        "state": game.build_player_state(token),
        "profile": existing_profile,
        "token": token,
        "is_ready": token in game.ready,
        "vote_update": build_vote_update(),
    }, room=sid)

    # Broadcast updated player states
    player_states = []
    for t in game.players:
        player_profile = game.token_to_profile.get(t, "Unknown")
        is_connected = t in game.connected_tokens
        is_ready = t in game.ready

        status = []
        if not is_connected:
            status.append("disconnected")
        elif not game.started and is_ready:
            status.append("ready")
        elif not game.started and not is_ready:
            status.append("not ready")

        player_states.append({
            "name": player_profile,
            "connected": is_connected,
            "ready": is_ready,
            "status": " (" + ", ".join(status) + ")" if status else ""
        })
    # Also send base profile mapping for frontend cross-out logic
    base_profiles = getattr(game, "custom_profile_base", {})
    socketio.emit("player_states", {"players": player_states, "base_profiles": base_profiles}, namespace="/")


@socketio.on("join_profile")

def join_profile(data):
    sid = request.sid
    profile_name = data.get("profile")
    base_profile = data.get("base_profile") or profile_name
    token = data.get("token")  # persistent client token

    if not token:
        emit("error", {"msg": "Missing player token"})
        return

    # If guest selected, create a new numbered guest profile
    if base_profile == "Guest":
        new_guest = game.create_guest_profile()
        base_profile = new_guest.name
        if profile_name == "Guest":
            profile_name = new_guest.name
    elif base_profile.startswith("Guest"):
        existing = [p for p in game.profile_manager.guest_profiles if p.name == base_profile]
        if not existing:
            new_guest = game.create_guest_profile()
            base_profile = new_guest.name
            if profile_name == base_profile:
                profile_name = new_guest.name

    # Check if this token already has a profile (reconnection)
    existing_profile = game.token_to_profile.get(token)
    if existing_profile:
        # Reconnection: update SID and restore state
        game.update_sid(token, sid)
        profile_name = existing_profile
    else:
        # New connection: assign profile (custom name allowed, but image from base_profile)
        success = game.assign_profile(profile_name, token, sid)
        if not success:
            emit("error", {"msg": "Profile already taken"})
            return
        # If the game is already running, make this player a spectator instead
        if game.started:
            game.spectators.append(token)
            if not hasattr(game, "custom_profile_base"):
                game.custom_profile_base = {}
            game.custom_profile_base[profile_name] = base_profile
            game.connected_tokens.add(token)
            game.token_dice_theme[token] = data.get("dice_theme") or "default"
            emit("reconnect_state", {
                "state": game.build_player_state(token),
                "profile": profile_name,
                "token": token,
                "is_ready": False,
                "vote_update": build_vote_update(),
            }, room=sid)
            emit_state_to_all()
            return
        # Add to players list
        game.players.append(token)
        # Store base_profile for image lookup
        if not hasattr(game, "custom_profile_base"):
            game.custom_profile_base = {}
        game.custom_profile_base[profile_name] = base_profile

    # Store dice theme for this player
    dice_theme = data.get("dice_theme") or "default"
    game.token_dice_theme[token] = dice_theme

    # Ensure dice exist for this profile
    if profile_name not in game.dice:
        game.dice[profile_name] = [random.randint(1, 6) for _ in range(5)]

    # Send reconnect state to this player
    emit("reconnect_state", {
        "state": game.build_player_state(token),
        "profile": profile_name,
        "token": token,
        "is_ready": token in game.ready,
        "vote_update": build_vote_update(),
    }, room=sid)

    # Add token to connected players
    game.connected_tokens.add(token)

    # Broadcast player states to all clients
    player_states = []
    for t in game.players:
        player_profile = game.token_to_profile.get(t, "Unknown")
        is_connected = t in game.connected_tokens
        is_ready = t in game.ready

        status = []
        if not is_connected:
            status.append("disconnected")
        elif not game.started and is_ready:
            status.append("ready")
        elif not game.started and not is_ready:
            status.append("not ready")

        player_states.append({
            "name": player_profile,
            "connected": is_connected,
            "ready": is_ready,
            "status": " (" + ", ".join(status) + ")" if status else ""
        })
    for t in game.spectators:
        player_profile = game.token_to_profile.get(t, "Unknown")
        is_connected = t in game.connected_tokens
        player_states.append({
            "name": player_profile,
            "connected": is_connected,
            "ready": False,
            "status": " (spectating)"
        })
    base_profiles = getattr(game, "custom_profile_base", {})
    socketio.emit("player_states", {"players": player_states, "base_profiles": base_profiles}, namespace="/")

    # Broadcast available profiles
    socketio.emit("available_profiles", {
        "profiles": build_available_profiles_payload(),
        "dice_sets": get_available_dice_sets()
    })

    # Broadcast updated dice to all players
    emit_state_to_all()


@socketio.on("leave_lobby")
def on_leave_lobby():
    sid = request.sid
    token = game.sid_to_token.get(sid)
    if not token or game.started:
        return

    profile_name = game.token_to_profile.get(token)

    if token in game.players:
        game.players.remove(token)
    game.ready.discard(token)
    game.connected_tokens.discard(token)
    game.token_dice_count.pop(token, None)
    game.token_dice_theme.pop(token, None)

    if profile_name and profile_name in game.dice:
        del game.dice[profile_name]
    if hasattr(game, "custom_profile_base") and profile_name in game.custom_profile_base:
        del game.custom_profile_base[profile_name]

    if game.countdown_active:
        game.countdown_active = False
        socketio.emit("countdown_stopped", namespace="/")

    game.mode_votes.pop(token, None)
    game.gatling_votes.pop(token, None)

    game.release_profile(token)

    emit("left_lobby")

    player_states = []
    for t in game.players:
        player_profile = game.token_to_profile.get(t, "Unknown")
        is_connected = t in game.connected_tokens
        is_ready = t in game.ready
        status = []
        if not is_connected:
            status.append("disconnected")
        elif not game.started and is_ready:
            status.append("ready")
        elif not game.started and not is_ready:
            status.append("not ready")
        player_states.append({
            "name": player_profile,
            "connected": is_connected,
            "ready": is_ready,
            "status": " (" + ", ".join(status) + ")" if status else ""
        })
    base_profiles = getattr(game, "custom_profile_base", {})
    socketio.emit("player_states", {"players": player_states, "base_profiles": base_profiles}, namespace="/")
    socketio.emit("available_profiles", {
        "profiles": build_available_profiles_payload(),
        "dice_sets": get_available_dice_sets()
    }, namespace="/")
    socketio.emit("vote_update", build_vote_update(), namespace="/")


@socketio.on("ready")
def on_ready():
    sid = request.sid
    token = game.sid_to_token.get(sid)
    if not token:
        emit("error", {"msg": "Not connected properly"})
        return
    
    game.ready.add(token)
    
    # Broadcast updated player states
    player_states = []
    for t in game.players:
        player_profile = game.token_to_profile.get(t, "Unknown")
        is_connected = t in game.connected_tokens
        is_ready = t in game.ready
        
        status = []
        if not is_connected:
            status.append("disconnected")
        elif not game.started and is_ready:
            status.append("ready")
        elif not game.started and not is_ready:
            status.append("not ready")
        
        player_states.append({
            "name": player_profile,
            "connected": is_connected,
            "ready": is_ready,
            "status": " (" + ", ".join(status) + ")" if status else ""
        })
    base_profiles = getattr(game, "custom_profile_base", {})
    socketio.emit("player_states", {"players": player_states, "base_profiles": base_profiles}, namespace="/")
    
    check_start_countdown()


@socketio.on("not_ready")
def on_not_ready():
    sid = request.sid
    token = game.sid_to_token.get(sid)
    if not token:
        emit("error", {"msg": "Not connected properly"})
        return
    
    game.ready.discard(token)
    
    # Broadcast updated player states
    player_states = []
    for t in game.players:
        player_profile = game.token_to_profile.get(t, "Unknown")
        is_connected = t in game.connected_tokens
        is_ready = t in game.ready
        
        status = []
        if not is_connected:
            status.append("disconnected")
        elif not game.started and is_ready:
            status.append("ready")
        elif not game.started and not is_ready:
            status.append("not ready")
        
        player_states.append({
            "name": player_profile,
            "connected": is_connected,
            "ready": is_ready,
            "status": " (" + ", ".join(status) + ")" if status else ""
        })
    base_profiles = getattr(game, "custom_profile_base", {})
    socketio.emit("player_states", {"players": player_states, "base_profiles": base_profiles}, namespace="/")
    
    if game.countdown_active:
        game.countdown_active = False
        socketio.emit("countdown_stopped", namespace="/")

# ----------------- Roll and Turn -----------------
@socketio.on("roll")
def on_roll():
    sid = request.sid
    token = game.sid_to_token.get(sid)
    
    if not token:
        emit("error", {"msg": "Not connected properly"}, room=sid)
        return
    
    if not game.started:
        emit("error", {"msg": "Game has not started yet."}, room=sid)
        return

    if game.phase != "roll":
        emit("error", {"msg": "Rolling is not active."}, room=sid)
        return

    if token in game.rolled_tokens:
        emit("error", {"msg": "You already rolled this round."}, room=sid)
        return

    if game.token_dice_count.get(token, 0) <= 0:
        emit("error", {"msg": "No dice remaining."}, room=sid)
        return

    game.roll_dice(token)
    game.mark_rolled(token)
    emit_state_to_all()

    if game.all_active_rolled():
        game.token_last_bid = {}
        game.bids_made_this_round = set()  # Clear bids for new bidding round
        game.phase = "bidding"
        current_profile = game.token_to_profile.get(game.get_current_player(), None)
        socketio.emit("turn_update", {"current_turn": current_profile}, namespace="/")
        emit_state_to_all()


# ----------------- Bidding -----------------
@socketio.on("make_bid")
def on_make_bid(data):
    sid = request.sid
    token = game.sid_to_token.get(sid)
    if not token:
        emit("error", {"msg": "Not connected properly"}, room=sid)
        return

    count = data.get("count")
    value = data.get("value")
    if count is None or value is None:
        emit("error", {"msg": "Invalid bid"}, room=sid)
        return

    try:
        count = int(count)
        value = int(value)
    except ValueError:
        emit("error", {"msg": "Invalid bid"}, room=sid)
        return

    success, message = game.place_bid(token, count, value)
    if not success:
        emit("error", {"msg": message}, room=sid)
        return

    game.advance_turn()
    current_profile = game.token_to_profile.get(game.get_current_player(), None)
    
    # Emit bid message to all players
    bidder_profile = game.token_to_profile.get(token)
    socketio.emit("bid_made", {"bidder": bidder_profile, "count": count, "value": value}, namespace="/")
    
    socketio.emit("turn_update", {"current_turn": current_profile}, namespace="/")
    emit_state_to_all()


@socketio.on("call_liar")
def on_call_liar():
    sid = request.sid
    token = game.sid_to_token.get(sid)
    if not token:
        emit("error", {"msg": "Not connected properly"}, room=sid)
        return

    current_token = game.get_current_player()
    if token != current_token:
        emit("error", {"msg": "Not your turn!"}, room=sid)
        return

    # Snapshot dice before applying losses so reveal matches the actual rolls
    pre_all_dice = {}
    tokens_for_dice = game.all_game_players if game.all_game_players else game.players
    for t in tokens_for_dice:
        profile = game.get_profile_name(t)
        pre_all_dice[profile] = list(game.dice.get(profile, []))

    success, message, result = game.resolve_challenge(token)
    if not success:
        emit("error", {"msg": message}, room=sid)
        return

    if result:
        # Build all revealed dice for the challenge resolution display
        socketio.emit("round_result", {
            "bid": result["bid"],
            "actual": result["actual"],
            "bidder": game.get_profile_name(result["bidder"]),
            "challenger": game.get_profile_name(result["challenger"]),
            "losses": {game.get_profile_name(t): loss for t, loss in result["loss_map"].items()},
            "winner": game.get_profile_name(result["winner"]),
            "eliminated": [game.get_profile_name(t) for t in result.get("eliminated", [])],
            "all_dice": pre_all_dice,
            "dice_themes": {game.get_profile_name(t): game.token_dice_theme.get(t, "default") for t in tokens_for_dice},
            "game_over": game.game_over
        }, namespace="/")

    if game.game_over:
        def emit_game_over():
            socketio.sleep(3)
            emit_state_to_all()
            # Pick a random celebration video from the folder
            celebration_dir = os.path.join(BASE_DIR, "static", "assets", "celebration")
            videos = [f for f in os.listdir(celebration_dir) if f.endswith(".mp4")]
            payload = {
                "winner": game.get_profile_name(game.winner_token)
            }
            # Use base profile for celebration lookup
            winner_profile_name = game.get_profile_name(game.winner_token)
            base_profiles = getattr(game, "custom_profile_base", {})
            base_profile = base_profiles.get(winner_profile_name, winner_profile_name)
            winner_profile = None
            all_profiles = game.profile_manager.standard_profiles + game.profile_manager.guest_profiles
            for p in all_profiles:
                if p.name == base_profile:
                    winner_profile = p
                    break
            # Add winner profile image URL if available
            if winner_profile and winner_profile.image:
                payload["winner_profile_image"] = f"/profile_image/{base_profile}"

            if winner_profile and winner_profile.celebration and os.path.exists(winner_profile.celebration):
                # Use profile-specific celebration video served via dedicated route
                payload["celebration_video_url"] = f"/profile_celebration/{base_profile}"
            elif videos:
                # Fallback to random video from celebration folder
                chosen_video = random.choice(videos)
                payload["celebration_video_url"] = f"/static/assets/celebration/{chosen_video}"
            # If no videos, do not include celebration_video_url
            socketio.emit(
                "game_over",
                payload,
                namespace="/"
            )

        socketio.start_background_task(emit_game_over)
    else:
        current_profile = game.token_to_profile.get(game.get_current_player(), None)
        socketio.emit("turn_update", {"current_turn": current_profile}, namespace="/")
        emit_state_to_all()


@socketio.on("rematch_accept")
def on_rematch_accept():
    sid = request.sid
    token = game.sid_to_token.get(sid)
    if not token:
        emit("error", {"msg": "Not connected properly"}, room=sid)
        return

    if not game.game_over:
        emit("error", {"msg": "Game is not over"}, room=sid)
        return

    game.rematch_votes.add(token)
    
    # Count total players who were in the game (including eliminated ones)
    total_players = len(game.all_game_players) if game.all_game_players else len(game.players)

    # Check if all players who were in the game have voted for rematch
    if len(game.rematch_votes) >= total_players and total_players > 1:
        # Reset game state to lobby
        game.reset_for_rematch()
        
        # Build player states for lobby view
        player_states = []
        for t in game.players:
            player_profile = game.token_to_profile.get(t, "Unknown")
            is_connected = t in game.connected_tokens
            is_ready = t in game.ready  # Should be False for all
            
            status = []
            if not is_connected:
                status.append("disconnected")
            elif not game.started and is_ready:
                status.append("ready")
            elif not game.started and not is_ready:
                status.append("not ready")
            
            player_states.append({
                "name": player_profile,
                "connected": is_connected,
                "ready": is_ready,
                "status": " (" + ", ".join(status) + ")" if status else ""
            })
        
        # Broadcast rematch reset to all players
        vote_update = build_vote_update()
        for player_token in game.players:
            player_sid = game.token_to_sid.get(player_token)
            if player_sid:
                socketio.emit("rematch_reset", {
                    "players": player_states,
                    "bidding_mode": game.settings["bidding_mode"],
                    "gatling": game.settings["gatling"],
                    "vote_update": vote_update
                }, room=player_sid, namespace="/")

        player_states = []
        for t in game.players:
            player_profile = game.token_to_profile.get(t, "Unknown")
            is_connected = t in game.connected_tokens
            is_ready = t in game.ready

            status = []
            if not is_connected:
                status.append("disconnected")
            elif not game.started and is_ready:
                status.append("ready")
            elif not game.started and not is_ready:
                status.append("not ready")

            player_states.append({
                "name": player_profile,
                "connected": is_connected,
                "ready": is_ready,
                "status": " (" + ", ".join(status) + ")" if status else ""
            })

        base_profiles = getattr(game, "custom_profile_base", {})
        socketio.emit("player_states", {"players": player_states, "base_profiles": base_profiles}, namespace="/")
        socketio.emit("vote_update", build_vote_update(), namespace="/")
        emit_state_to_all()


# ----------------- Lobby Voting -----------------
@socketio.on("vote_mode")
def on_vote_mode(data):
    sid = request.sid
    token = game.sid_to_token.get(sid)
    if not token or game.started:
        return

    mode = data.get("mode")
    if mode in ["standard", "increase_count_only"]:
        if game.mode_votes.get(token) == mode:
            del game.mode_votes[token]  # toggle off
        else:
            game.mode_votes[token] = mode
    elif mode is None:
        game.mode_votes.pop(token, None)
    else:
        emit("error", {"msg": "Invalid mode"})
        return

    socketio.emit("vote_update", build_vote_update(), namespace="/")


@socketio.on("vote_gatling")
def on_vote_gatling(data):
    sid = request.sid
    token = game.sid_to_token.get(sid)
    if not token or game.started:
        return

    raw = data.get("enabled")
    if raw is None:
        game.gatling_votes.pop(token, None)
    elif isinstance(raw, bool):
        if game.gatling_votes.get(token) == raw:
            del game.gatling_votes[token]  # toggle off
        else:
            game.gatling_votes[token] = raw
    else:
        emit("error", {"msg": "Invalid gatling value"})
        return

    socketio.emit("vote_update", build_vote_update(), namespace="/")


# ----------------- Connect -----------------
@socketio.on("send_emote")
def on_send_emote(data):
    sid = request.sid
    token = game.sid_to_token.get(sid)
    if not token:
        emit("error", {"msg": "Not connected properly"}, room=sid)
        return

    emote_key = data.get("emote")
    if not emote_key:
        emit("error", {"msg": "No emote specified"}, room=sid)
        return

    profile_name = game.get_profile_name(token)

    # Resolve custom name → base profile name so emotes are loaded from the right folder
    base_name = getattr(game, "custom_profile_base", {}).get(profile_name, profile_name)
    # Look for profile-specific emotes (emotes.json or index.json), fallback to default
    custom_dir = os.path.join(BASE_DIR, "profiles", "custom", base_name)
    custom_emotes = os.path.join(custom_dir, "emotes.json")
    custom_index = os.path.join(custom_dir, "index.json")
    default_path = os.path.join(BASE_DIR, "static", "assets", "emotes", "index.json")
    emotes = {}
    try:
        import json

        if os.path.exists(custom_emotes):
            with open(custom_emotes, "r", encoding="utf-8") as f:
                emotes = json.load(f)
        elif os.path.exists(custom_index):
            with open(custom_index, "r", encoding="utf-8") as f:
                emotes = json.load(f)
        elif os.path.exists(default_path):
            with open(default_path, "r", encoding="utf-8") as f:
                emotes = json.load(f)
    except Exception:
        emotes = {}

    if emote_key not in emotes:
        emit("error", {"msg": "Invalid emote"}, room=sid)
        return

    payload = {
        "from": profile_name,
        "emote": emote_key,
        "meta": emotes.get(emote_key)
    }

    socketio.emit("player_emote", payload, namespace="/")

@socketio.on("connect")
def on_connect():
    sid = request.sid
    # Don't add to connected_tokens yet - wait for join_profile
    # Inform the new player of their current state
    emit("connection_ack", {"sid": sid})


# ----------------- Disconnect -----------------
@socketio.on("disconnect")
def on_disconnect():
    sid = request.sid
    token = game.sid_to_token.get(sid)
    
    if token:
        game.connected_tokens.discard(token)
        del game.sid_to_token[sid]

        # Build and broadcast updated player states
        player_states = []
        for t in game.players:
            player_profile = game.token_to_profile.get(t, "Unknown")
            is_connected = t in game.connected_tokens
            is_ready = t in game.ready
            
            status = []
            if not is_connected:
                status.append("disconnected")
            elif not game.started and is_ready:
                status.append("ready")
            elif not game.started and not is_ready:
                status.append("not ready")
            
            player_states.append({
                "name": player_profile,
                "connected": is_connected,
                "ready": is_ready,
                "status": " (" + ", ".join(status) + ")" if status else ""
            })

        base_profiles = getattr(game, "custom_profile_base", {})
        socketio.emit("player_states", {"players": player_states, "base_profiles": base_profiles}, namespace="/")
        emit_state_to_all()



if __name__ == "__main__":
    socketio.run(app, host="0.0.0.0", port=5000)
