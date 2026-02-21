
(function () {
  const { socket, state, game } = window.App;

  function ready() {
    socket.emit("ready");
    const actionReady = document.getElementById("action_ready");
    if (actionReady) {
      actionReady.textContent = "Not Ready";
      actionReady.onclick = notReady;
    }
    const exitLobbyBtn = document.getElementById("action_exit_lobby");
    if (exitLobbyBtn) exitLobbyBtn.disabled = true;
  }

  function notReady() {
    socket.emit("not_ready");
    const actionReady = document.getElementById("action_ready");
    if (actionReady) {
      actionReady.textContent = "Ready";
      actionReady.onclick = ready;
    }
    const exitLobbyBtn = document.getElementById("action_exit_lobby");
    if (exitLobbyBtn) exitLobbyBtn.disabled = false;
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

  // Update ready/not-ready labels on player pills whenever lobby state changes
  socket.on("player_states", (data) => {
    state.playerStatuses = {};
    (data.players || []).forEach((p) => {
      state.playerStatuses[p.name] = p.status || "";
    });
    if (game.renderPlayers && state.lastState) {
      const displayPlayers = state.lastState.all_players || state.lastState.players || [];
      const themeMap = state.lastState.dice_themes || {};
      game.renderPlayers(displayPlayers, state.lastState.current_turn, {}, {}, themeMap);
    }
  });

  socket.on("countdown", (data) => {
    const logEl = document.getElementById("log");
    if (logEl) logEl.textContent = "Game starts in " + data.remaining + "...";
  });

  socket.on("countdown_stopped", () => {
    const logEl = document.getElementById("log");
    if (logEl) logEl.textContent = "Countdown stopped!";
  });

  function setMode() {
    const modeSelect = document.getElementById("mode");
    if (!modeSelect) return;
    socket.emit("set_mode", { mode: modeSelect.value });
  }

  const modeSelect = document.getElementById("mode");
  if (modeSelect) modeSelect.addEventListener("change", setMode);

  socket.on("mode_set", (data) => {
    const selectedMode = document.getElementById("selected_mode");
    if (selectedMode) selectedMode.textContent = data.mode;
  });

  function setGatling() {
    const gatlingToggle = document.getElementById("gatling");
    if (!gatlingToggle) return;
    socket.emit("set_gatling", { enabled: gatlingToggle.checked });
  }

  const gatlingToggle = document.getElementById("gatling");
  if (gatlingToggle) gatlingToggle.addEventListener("change", setGatling);

  socket.on("gatling_set", (data) => {
    const selectedGatling = document.getElementById("selected_gatling");
    if (selectedGatling) selectedGatling.textContent = data.enabled ? "On" : "Off";
    const toggle = document.getElementById("gatling");
    if (toggle) toggle.checked = !!data.enabled;
  });

  socket.on("reconnect_state", (data) => {
    const yourProfile = document.getElementById("your_profile");
    if (yourProfile) yourProfile.textContent = data.profile;
    state.profile = data.profile;
    document.body.classList.add("in-game");

    if (data.state && data.state.dice_themes && data.state.dice_themes[state.profile]) {
      state.diceTheme = data.state.dice_themes[state.profile];
      localStorage.setItem("diceTheme", state.diceTheme);
      const diceSelect = document.getElementById("dice_theme");
      if (diceSelect) diceSelect.value = state.diceTheme;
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

    if (data.state && data.state.started) {
      const modeControls = document.getElementById("mode_controls");
      if (modeControls) modeControls.style.display = "none";
      const selectedMode = document.getElementById("selected_mode");
      if (selectedMode) selectedMode.textContent = data.state.bidding_mode;
      const selectedGatling = document.getElementById("selected_gatling");
      if (selectedGatling) selectedGatling.textContent = data.state.gatling ? "On" : "Off";
    } else {
      const modeControls = document.getElementById("mode_controls");
      if (modeControls) modeControls.style.display = data.is_creator ? "block" : "none";
      const selectedMode = document.getElementById("selected_mode");
      if (selectedMode) selectedMode.textContent = (data.state && data.state.bidding_mode) || "None";
      const selectedGatling = document.getElementById("selected_gatling");
      if (selectedGatling) selectedGatling.textContent = data.state && data.state.gatling ? "On" : "Off";
      const toggle = document.getElementById("gatling");
      if (toggle) toggle.checked = !!(data.state && data.state.gatling);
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
  });

  window.ready = ready;
  window.notReady = notReady;
  window.exitLobby = exitLobby;
})();
