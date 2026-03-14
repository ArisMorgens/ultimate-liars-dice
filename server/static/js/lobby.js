
(function () {
  const { socket, state, game } = window.App;

  const MSG_VOTE    = "Vote for settings above";
  const MSG_WAITING = "Waiting for other players to be ready…";
  const MSG_READY     = "Click Ready when set";

  function setLog(text) {
    const logEl = document.getElementById("log");
    if (logEl) logEl.textContent = text;
  }

  function ready() {
    socket.emit("ready");
    state.isReady = true;
    const actionReady = document.getElementById("action_ready");
    if (actionReady) {
      actionReady.textContent = "Not Ready";
      actionReady.onclick = notReady;
    }
    const exitLobbyBtn = document.getElementById("action_exit_lobby");
    if (exitLobbyBtn) exitLobbyBtn.disabled = true;
    setLog(MSG_WAITING);
  }

  function notReady() {
    socket.emit("not_ready");
    state.isReady = false;
    const actionReady = document.getElementById("action_ready");
    if (actionReady) {
      actionReady.textContent = "Ready";
      actionReady.onclick = ready;
    }
    const exitLobbyBtn = document.getElementById("action_exit_lobby");
    if (exitLobbyBtn) exitLobbyBtn.disabled = false;
    setLog(state.countdownActive
      ? "Countdown stopped — " + MSG_READY
      : MSG_VOTE + " · " + MSG_READY);
  }

  function exitLobby() {
    socket.emit("leave_lobby");
  }

  socket.on("left_lobby", () => {
    document.body.classList.remove("in-game");
    const gameUi = document.getElementById("game_ui");
    if (gameUi) gameUi.style.display = "none";
    const profileSelection = document.getElementById("profile_selection");
    if (profileSelection) profileSelection.style.display = "block";
    socket.emit("request_profiles");
  });

  // ---- Voting ----

  function voteMode(mode) {
    socket.emit("vote_mode", { mode });
  }

  function voteGatling(enabled) {
    socket.emit("vote_gatling", { enabled });
  }

  function applyVoteUpdate(data) {
    if (!data) return;

    const modeProbs    = data.mode_probs    || { standard: 50, increase_count_only: 50 };
    const gatlingProbs = data.gatling_probs || { on: 50, off: 50 };
    const modeCounts   = data.mode_counts   || { standard: 0, increase_count_only: 0 };
    const gatCounts    = data.gatling_counts || { on: 0, off: 0 };

    const stdPct  = modeProbs.standard;
    const coPct   = modeProbs.increase_count_only;
    const gonPct  = gatlingProbs.on;
    const goffPct = gatlingProbs.off;

    const fmtVotes = (n) => n === 1 ? "1 vote" : n + " votes";

    // Update percentage badges
    const el = (id) => document.getElementById(id);
    if (el("vote_standard_count"))   el("vote_standard_count").textContent   = stdPct  + "%";
    if (el("vote_count_only_count")) el("vote_count_only_count").textContent = coPct   + "%";
    if (el("vote_gatling_on_count")) el("vote_gatling_on_count").textContent = gonPct  + "%";
    if (el("vote_gatling_off_count"))el("vote_gatling_off_count").textContent= goffPct + "%";

    // Update vote tally labels
    if (el("tally_standard"))    el("tally_standard").textContent    = fmtVotes(modeCounts.standard);
    if (el("tally_count_only"))  el("tally_count_only").textContent  = fmtVotes(modeCounts.increase_count_only);
    if (el("tally_gatling_on"))  el("tally_gatling_on").textContent  = fmtVotes(gatCounts.on);
    if (el("tally_gatling_off")) el("tally_gatling_off").textContent = fmtVotes(gatCounts.off);

    // Animate probability bars
    if (el("bar_standard"))    el("bar_standard").style.width    = stdPct  + "%";
    if (el("bar_count_only"))  el("bar_count_only").style.width  = coPct   + "%";
    if (el("bar_gatling_on"))  el("bar_gatling_on").style.width  = gonPct  + "%";
    if (el("bar_gatling_off")) el("bar_gatling_off").style.width = goffPct + "%";

    // Reset and re-apply my-vote highlights
    ["vote_standard", "vote_count_only", "vote_gatling_on", "vote_gatling_off"].forEach((id) => {
      const card = el(id);
      if (card) card.classList.remove("my-vote");
    });

    const myVotes = (data.votes_by_player || {})[state.profile] || {};
    if (myVotes.mode === "standard"              && el("vote_standard"))    el("vote_standard").classList.add("my-vote");
    if (myVotes.mode === "increase_count_only"   && el("vote_count_only"))  el("vote_count_only").classList.add("my-vote");
    if (myVotes.gatling === true                 && el("vote_gatling_on"))  el("vote_gatling_on").classList.add("my-vote");
    if (myVotes.gatling === false                && el("vote_gatling_off")) el("vote_gatling_off").classList.add("my-vote");
  }

  socket.on("vote_update", applyVoteUpdate);

  // ---- Lobby player status ----

  socket.on("player_states", (data) => {
    state.playerStatuses = {};
    (data.players || []).forEach((p) => {
      state.playerStatuses[p.name] = p.status || "";
    });
    if (game.renderPlayers && state.lastState && !state.lastState.started) {
      const displayPlayers = (data.players || []).map(p => p.name);
      const themeMap = state.lastState.dice_themes || {};
      game.renderPlayers(displayPlayers, state.lastState.current_turn, {}, {}, themeMap);
    }
    const browsingEl = document.getElementById("browsing_count");
    if (browsingEl) browsingEl.textContent = data.browsing_count ?? 0;
  });

  socket.on("countdown", (data) => {
    state.countdownActive = true;
    if (state.isReady) {
      setLog("Game starts in " + data.remaining + "…");
    }
  });

  socket.on("countdown_stopped", () => {
    state.countdownActive = false;
    const suffix = state.isReady ? MSG_WAITING : MSG_READY;
    setLog("Countdown stopped — " + suffix);
  });

  socket.on("reconnect_state", (data) => {
    const yourProfile = document.getElementById("your_profile");
    if (yourProfile) yourProfile.textContent = data.profile;
    state.profile = data.profile;
    document.body.classList.add("in-game");

    if (data.state && data.state.dice_themes && data.state.dice_themes[state.profile]) {
      state.diceTheme = data.state.dice_themes[state.profile];
      localStorage.setItem("diceTheme", state.diceTheme);
    }

    const profileSelection = document.getElementById("profile_selection");
    if (profileSelection) profileSelection.style.display = "none";
    const gameUi = document.getElementById("game_ui");
    if (gameUi) gameUi.style.display = "block";

    if (data.state && game.renderState) game.renderState(data.state);
    if (game.updateActionBar) game.updateActionBar(data.state || { started: false });

    const actionReady = document.getElementById("action_ready");
    if (actionReady && data.state && !data.state.started) {
      const isReady = !!data.is_ready;
      actionReady.textContent = isReady ? "Not Ready" : "Ready";
      actionReady.onclick = isReady ? notReady : ready;
      const exitLobbyBtn = document.getElementById("action_exit_lobby");
      if (exitLobbyBtn) exitLobbyBtn.disabled = isReady;
    }

    const lobbyVoteControls = document.getElementById("lobby_vote_controls");
    const browsingDisplay = document.getElementById("browsing_count_display");
    const gameInfo = document.getElementById("game_info");
    if (data.state && data.state.started) {
      if (lobbyVoteControls) lobbyVoteControls.style.display = "none";
      if (browsingDisplay) browsingDisplay.style.display = "none";
      if (gameInfo) gameInfo.style.display = "block";
      const selectedMode = document.getElementById("selected_mode");
      if (selectedMode) selectedMode.textContent = data.state.bidding_mode;
      const selectedGatling = document.getElementById("selected_gatling");
      if (selectedGatling) selectedGatling.textContent = data.state.gatling ? "On" : "Off";
    } else {
      if (lobbyVoteControls) lobbyVoteControls.style.display = "block";
      if (browsingDisplay) browsingDisplay.style.display = "block";
      if (gameInfo) gameInfo.style.display = "none";
      applyVoteUpdate(data.vote_update);
      state.isReady = !!data.is_ready;
      setLog(state.isReady ? MSG_WAITING : MSG_VOTE + " · " + MSG_READY);
    }
  });

  socket.on("rematch_reset", (data) => {
    state.lastState = { ...(state.lastState || {}), started: false, phase: "lobby" };

    state.playerStatuses = {};
    if (data.players) {
      data.players.forEach((p) => {
        state.playerStatuses[p.name] = p.status || "";
      });
    }

    if (game.renderPlayers && state.lastState) {
      const displayPlayers = state.lastState.all_players || state.lastState.players || [];
      game.renderPlayers(displayPlayers, state.lastState.current_turn);
    }

    const actionReady = document.getElementById("action_ready");
    if (actionReady) {
      actionReady.textContent = "Ready";
      actionReady.onclick = ready;
    }
    const exitLobbyBtn = document.getElementById("action_exit_lobby");
    if (exitLobbyBtn) exitLobbyBtn.disabled = false;

    const lobbyVoteControls = document.getElementById("lobby_vote_controls");
    if (lobbyVoteControls) lobbyVoteControls.style.display = "block";
    const browsingDisplay = document.getElementById("browsing_count_display");
    if (browsingDisplay) browsingDisplay.style.display = "block";
    const gameInfo = document.getElementById("game_info");
    if (gameInfo) gameInfo.style.display = "none";

    applyVoteUpdate(data.vote_update);
    state.isReady = false;
    setLog(MSG_VOTE + " · " + MSG_READY);
  });

  window.ready = ready;
  window.notReady = notReady;
  window.exitLobby = exitLobby;
  window.voteMode = voteMode;
  window.voteGatling = voteGatling;
})();
