from flask import Flask, render_template, request
from flask_socketio import SocketIO, emit
import random
from game.state import GameState

app = Flask(__name__)
socketio = SocketIO(app, cors_allowed_origins="*")

game = GameState()


def build_available_profiles_payload():
    profiles = []
    for p in game.profile_manager.standard_profiles:
        if p.name == "Guest":
            profiles.append({"name": p.name, "emoji": p.emoji or ""})
            continue
        if p.name in game.profile_to_token:
            continue
        profiles.append({"name": p.name, "emoji": p.emoji or ""})
    return profiles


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

            game.started = True
            game.roll_all_dice()
            current_profile = game.token_to_profile.get(game.get_current_player(), None)
            socketio.emit("game_started", {
                "players": [game.token_to_profile.get(t, "Unknown") for t in game.players],
                "turn": current_profile,
                "dice": game.dice,
                "bidding_mode": game.settings["bidding_mode"]
            }, namespace="/")

        socketio.start_background_task(countdown)

# ----------------- Routes -----------------
@app.route("/")
def index():
    return render_template("index.html")


# ----------------- Socket Events -----------------
@socketio.on("request_profiles")
def send_profiles():
    emit("available_profiles", {
        "profiles": build_available_profiles_payload()
    })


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
        "players": [game.token_to_profile.get(t, "Unknown") for t in game.players],
        "dice": game.dice,
        "current_turn": game.token_to_profile.get(game.get_current_player(), None),
        "started": game.started,
        "ready": len([t for t in game.players if t in game.ready]),
        "bidding_mode": game.settings["bidding_mode"],
        "profile": existing_profile,
        "token": token,
        "is_creator": token == game.lobby_creator_token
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
    socketio.emit("player_states", {"players": player_states}, namespace="/")


@socketio.on("join_profile")
def join_profile(data):
    sid = request.sid
    profile_name = data.get("profile")
    token = data.get("token")  # persistent client token

    if not token:
        emit("error", {"msg": "Missing player token"})
        return

    # If guest selected, create a new numbered guest profile
    if profile_name == "Guest":
        new_guest = game.create_guest_profile()
        profile_name = new_guest.name
    elif profile_name.startswith("Guest"):
        existing = [p for p in game.profile_manager.guest_profiles if p.name == profile_name]
        if not existing:
            new_guest = game.create_guest_profile()
            profile_name = new_guest.name

    # Check if this token already has a profile (reconnection)
    existing_profile = game.token_to_profile.get(token)
    if existing_profile:
        # Reconnection: update SID and restore state
        game.update_sid(token, sid)
        profile_name = existing_profile
    else:
        # New connection: assign profile
        success = game.assign_profile(profile_name, token, sid)
        if not success:
            emit("error", {"msg": "Profile already taken"})
            return
        
        # Add to players list
        game.players.append(token)

    if game.lobby_creator_token is None:
        game.lobby_creator_token = token

    # Ensure dice exist for this profile
    if profile_name not in game.dice:
        game.dice[profile_name] = [random.randint(1, 6) for _ in range(5)]

    # Send reconnect state to this player
    emit("reconnect_state", {
        "players": [game.token_to_profile.get(t, "Unknown") for t in game.players],
        "dice": game.dice,
        "current_turn": game.token_to_profile.get(game.get_current_player(), None),
        "started": game.started,
        "ready": len([t for t in game.players if t in game.ready]),
        "bidding_mode": game.settings["bidding_mode"],
        "profile": profile_name,
        "token": token,
        "is_creator": token == game.lobby_creator_token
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
    socketio.emit("player_states", {"players": player_states}, namespace="/")

    # Broadcast available profiles
    socketio.emit("available_profiles", {
        "profiles": build_available_profiles_payload()
    })

    # Broadcast updated dice to all players
    socketio.emit("state", game.dice, namespace="/")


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
    socketio.emit("player_states", {"players": player_states}, namespace="/")
    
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
    socketio.emit("player_states", {"players": player_states}, namespace="/")
    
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

    current_token = game.get_current_player()
    if token != current_token:
        emit("error", {"msg": "Not your turn!"}, room=sid)
        return

    # Roll dice only for current player
    game.roll_dice(token)
    socketio.emit("state", game.dice, namespace="/")

    game.advance_turn()
    current_profile = game.token_to_profile.get(game.get_current_player(), None)
    socketio.emit("turn_update", {"current_turn": current_profile}, namespace="/")


# ----------------- Bidding Mode -----------------
@socketio.on("set_mode")
def on_set_mode(data):
    sid = request.sid
    token = game.sid_to_token.get(sid)
    
    if token != game.lobby_creator_token:
        emit("error", {"msg": "Only the lobby creator can select the mode"}, room=sid)
        return
    if game.started:
        emit("error", {"msg": "Cannot change mode after game start"}, room=sid)
        return

    mode = data.get("mode")
    if mode in ["standard", "increase_count_only"]:
        game.settings["bidding_mode"] = mode
        socketio.emit("mode_set", {"mode": mode}, namespace="/")
    else:
        emit("error", {"msg": "Invalid mode"}, room=sid)


# ----------------- Connect -----------------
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

        socketio.emit("player_states", {"players": player_states}, namespace="/")
        socketio.emit("state", game.dice)



if __name__ == "__main__":
    socketio.run(app, host="0.0.0.0", port=5000)
