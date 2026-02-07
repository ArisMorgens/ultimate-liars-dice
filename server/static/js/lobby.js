(function () {
  const { socket, state, game } = window.App;

  const diceThemeSelect = document.getElementById("dice_theme");
  if (diceThemeSelect) {
    diceThemeSelect.value = state.diceTheme;
    diceThemeSelect.addEventListener("change", () => {
      state.diceTheme = diceThemeSelect.value || "default";
      localStorage.setItem("diceTheme", state.diceTheme);
      if (state.lastState && game.renderState) {
        game.renderState(state.lastState);
      }
    });
  }

  socket.emit("request_profiles");
  socket.emit("reconnect_with_token", { token: state.playerToken });

  socket.on("available_profiles", (data) => {
    const select = document.getElementById("profile");
    if (select) {
      select.innerHTML = "";
      data.profiles.forEach((p) => {
        const option = document.createElement("option");
        option.value = p.name;
        option.textContent = `${p.name} ${p.emoji || ""}`;
        select.appendChild(option);
      });
    }

    const diceSelect = document.getElementById("dice_theme");
    if (diceSelect && data.dice_sets) {
      diceSelect.innerHTML = "";
      data.dice_sets.forEach((setName) => {
        const option = document.createElement("option");
        option.value = setName;
        option.textContent = setName;
        if (setName === state.diceTheme) {
          option.selected = true;
        }
        diceSelect.appendChild(option);
      });
    }
  });

  function joinProfile() {
    const profileSelect = document.getElementById("profile");
    if (profileSelect) {
      state.profile = profileSelect.value;
    }
    socket.emit("join_profile", {
      profile: state.profile,
      token: state.playerToken,
      dice_theme: state.diceTheme,
    });
    const profileSelection = document.getElementById("profile_selection");
    if (profileSelection) {
      profileSelection.style.display = "none";
    }
    const gameUi = document.getElementById("game_ui");
    if (gameUi) {
      gameUi.style.display = "block";
    }
    document.body.classList.add("in-game");

    const yourProfile = document.getElementById("your_profile");
    if (yourProfile) {
      yourProfile.textContent = state.profile;
    }

    const actionReady = document.getElementById("action_ready");
    if (actionReady) {
      actionReady.textContent = "Ready";
      actionReady.onclick = ready;
    }

    if (game.updateActionBar) {
      game.updateActionBar({ started: false });
    }
  }

  function ready() {
    socket.emit("ready");
    const actionReady = document.getElementById("action_ready");
    if (actionReady) {
      actionReady.textContent = "Not Ready";
      actionReady.onclick = notReady;
    }
  }

  function notReady() {
    socket.emit("not_ready");
    const actionReady = document.getElementById("action_ready");
    if (actionReady) {
      actionReady.textContent = "Ready";
      actionReady.onclick = ready;
    }
  }

  socket.on("countdown", (data) => {
    const logEl = document.getElementById("log");
    if (logEl) {
      logEl.textContent = "Game starts in " + data.remaining + "...";
    }
  });

  socket.on("countdown_stopped", () => {
    const logEl = document.getElementById("log");
    if (logEl) {
      logEl.textContent = "Countdown stopped!";
    }
  });

  function setMode() {
    const modeSelect = document.getElementById("mode");
    if (!modeSelect) {
      return;
    }
    socket.emit("set_mode", { mode: modeSelect.value });
  }

  const modeSelect = document.getElementById("mode");
  if (modeSelect) {
    modeSelect.addEventListener("change", setMode);
  }

  socket.on("mode_set", (data) => {
    const selectedMode = document.getElementById("selected_mode");
    if (selectedMode) {
      selectedMode.textContent = data.mode;
    }
  });

  function setGatling() {
    const gatlingToggle = document.getElementById("gatling");
    if (!gatlingToggle) {
      return;
    }
    socket.emit("set_gatling", { enabled: gatlingToggle.checked });
  }

  const gatlingToggle = document.getElementById("gatling");
  if (gatlingToggle) {
    gatlingToggle.addEventListener("change", setGatling);
  }

  socket.on("gatling_set", (data) => {
    const selectedGatling = document.getElementById("selected_gatling");
    if (selectedGatling) {
      selectedGatling.textContent = data.enabled ? "On" : "Off";
    }
    const gatlingToggle = document.getElementById("gatling");
    if (gatlingToggle) {
      gatlingToggle.checked = !!data.enabled;
    }
  });

  socket.on("reconnect_state", (data) => {
    const yourProfile = document.getElementById("your_profile");
    if (yourProfile) {
      yourProfile.textContent = data.profile;
    }
    state.profile = data.profile;
    document.body.classList.add("in-game");

    if (data.state && data.state.dice_themes && data.state.dice_themes[state.profile]) {
      state.diceTheme = data.state.dice_themes[state.profile];
      localStorage.setItem("diceTheme", state.diceTheme);
      const diceSelect = document.getElementById("dice_theme");
      if (diceSelect) {
        diceSelect.value = state.diceTheme;
      }
    }

    const profileSelection = document.getElementById("profile_selection");
    if (profileSelection) {
      profileSelection.style.display = "none";
    }
    const gameUi = document.getElementById("game_ui");
    if (gameUi) {
      gameUi.style.display = "block";
    }

    if (data.state && game.renderState) {
      game.renderState(data.state);
    }

    if (game.updateActionBar) {
      game.updateActionBar(data.state || { started: false });
    }

    const actionReady = document.getElementById("action_ready");
    if (actionReady && data.state && !data.state.started) {
      const isReady = data.state && data.state.players && data.state.players.includes(data.profile)
        ? false
        : false;
      actionReady.textContent = isReady ? "Not Ready" : "Ready";
      actionReady.onclick = isReady ? notReady : ready;
    }

    if (data.state && data.state.started) {
      const modeControls = document.getElementById("mode_controls");
      if (modeControls) {
        modeControls.style.display = "none";
      }
      const selectedMode = document.getElementById("selected_mode");
      if (selectedMode) {
        selectedMode.textContent = data.state.bidding_mode;
      }
      const selectedGatling = document.getElementById("selected_gatling");
      if (selectedGatling) {
        selectedGatling.textContent = data.state.gatling ? "On" : "Off";
      }
    } else {
      const modeControls = document.getElementById("mode_controls");
      if (modeControls) {
        modeControls.style.display = data.is_creator ? "block" : "none";
      }
      const selectedMode = document.getElementById("selected_mode");
      if (selectedMode) {
        selectedMode.textContent = (data.state && data.state.bidding_mode) || "None";
      }
      const selectedGatling = document.getElementById("selected_gatling");
      if (selectedGatling) {
        selectedGatling.textContent = data.state && data.state.gatling ? "On" : "Off";
      }
      const gatlingToggle = document.getElementById("gatling");
      if (gatlingToggle) {
        gatlingToggle.checked = !!(data.state && data.state.gatling);
      }
    }
  });

  socket.on("no_profile", () => {
    const profileSelection = document.getElementById("profile_selection");
    if (profileSelection) {
      profileSelection.style.display = "block";
    }
    const gameUi = document.getElementById("game_ui");
    if (gameUi) {
      gameUi.style.display = "none";
    }
    document.body.classList.remove("in-game");

    const actionReady = document.getElementById("action_ready");
    if (actionReady) {
      actionReady.textContent = "Ready";
      actionReady.onclick = ready;
    }

    if (game.updateActionBar) {
      game.updateActionBar({ started: false });
    }
  });

  socket.on("player_states", (data) => {
    state.playerStatuses = {};
    data.players.forEach((p) => {
      const hideStatus = state.lastState && state.lastState.started;
      state.playerStatuses[p.name] = hideStatus ? "" : p.status || "";
    });
    if (state.lastState && game.renderPlayers) {
      const displayPlayers = state.lastState.all_players || state.lastState.players;
      game.renderPlayers(displayPlayers, state.lastState.current_turn);
    }

    if (state.profile) {
      const me = data.players.find((p) => p.name === state.profile);
      if (me) {
        const actionReady = document.getElementById("action_ready");
        if (actionReady && !state.lastState?.started) {
          const isReady = !!me.ready;
          actionReady.textContent = isReady ? "Not Ready" : "Ready";
          actionReady.onclick = isReady ? notReady : ready;
        }
      }
    }
  });

  socket.on("rematch_reset", (data) => {
    state.lastState = {
      ...(state.lastState || {}),
      started: false,
      phase: "lobby",
    };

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
  });

  window.joinProfile = joinProfile;
  window.ready = ready;
  window.notReady = notReady;
})();
