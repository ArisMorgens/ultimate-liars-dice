
(function () {
  const { socket, state, game } = window.App;

  // --- Lobby UI logic ---
  let selectedProfile = null;
  let selectedDiceSet = null;
  let availableProfiles = [];
  let availableDiceSets = [];

  // Track picked profiles and joined names
  let pickedProfiles = new Set();
  let joinedNames = new Set();

  function renderProfileGrid(profiles) {
    const grid = document.getElementById("profile_grid");
    grid.innerHTML = "";
    profiles.forEach((p) => {
      const isPicked = pickedProfiles.has(p.name);
      const card = document.createElement("div");
      card.className = "profile-card" + (isPicked ? " picked" : "");
      card.tabIndex = isPicked ? -1 : 0;
      card.setAttribute("data-profile", p.name);

      const img = document.createElement("img");
      img.src = `/profile_image/${encodeURIComponent(p.name)}`;
      img.alt = p.name + " profile";
      img.onerror = function () { this.src = "/static/assets/emotes/index.png"; };

      const name = document.createElement("div");
      name.className = "profile-name";
      name.textContent = p.name;

      card.appendChild(img);
      card.appendChild(name);

      if (isPicked) {
        const pickedLabel = document.createElement("div");
        pickedLabel.className = "picked-label";
        pickedLabel.textContent = "picked";
        card.appendChild(pickedLabel);
      } else {
        card.onclick = () => {
          selectProfile(p.name);
        };
        card.onkeydown = (e) => {
          if (e.key === "Enter" || e.key === " ") selectProfile(p.name);
        };
      }

      grid.appendChild(card);
    });
  }

  function renderDiceSetGrid(diceSets) {
    const grid = document.getElementById("dice_set_grid");
    grid.innerHTML = "";
    diceSets.forEach((setName) => {
      const card = document.createElement("div");
      card.className = "dice-set-card";
      card.tabIndex = 0;
      card.setAttribute("data-dice-set", setName);

      const label = document.createElement("div");
      label.className = "dice-set-name";
      label.textContent = setName;

      const preview = document.createElement("div");
      preview.className = "dice-preview";
      for (let i = 1; i <= 5; i++) {
        const img = document.createElement("img");
        img.src = `/static/assets/dice/${setName}/${i}.png`;
        img.alt = `${setName} die ${i}`;
        preview.appendChild(img);
      }

      card.appendChild(label);
      card.appendChild(preview);

      card.onclick = () => {
        selectDiceSet(setName);
      };
      card.onkeydown = (e) => {
        if (e.key === "Enter" || e.key === " ") selectDiceSet(setName);
      };

      grid.appendChild(card);
    });
  }

  function selectProfile(name) {
    selectedProfile = name;
    // Do not hide the custom name error here
    // Highlight selected
    document.querySelectorAll(".profile-card").forEach((el) => {
      el.classList.toggle("selected", el.getAttribute("data-profile") === name);
    });
    updateJoinButton();
  }

  function selectDiceSet(setName) {
    selectedDiceSet = setName;
    document.querySelectorAll(".dice-set-card").forEach((el) => {
      el.classList.toggle("selected", el.getAttribute("data-dice-set") === setName);
    });
    updateJoinButton();
  }

  function updateJoinButton() {
    const btn = document.getElementById("join_button");
    const customInput = document.getElementById("custom_profile_name");
    let customName = customInput ? customInput.value.trim() : "";
    let nameError = false;
    if (customName.length > 0 && (customName.length < 2 || customName.length > 18)) nameError = true;
    else if (customName.length > 0 && joinedNames.has(customName)) nameError = true;
    // Only allow join if a profile is selected, not picked, and name is valid (or blank)
    btn.disabled = !selectedProfile || !selectedDiceSet || pickedProfiles.has(selectedProfile) || nameError;
  }

  function joinProfile() {
    const customInput = document.getElementById("custom_profile_name");
    let customName = customInput ? customInput.value.trim() : "";
    let nameError = false;
    if (customName.length > 0 && (customName.length < 2 || customName.length > 18)) nameError = true;
    else if (customName.length > 0 && joinedNames.has(customName)) nameError = true;
    if (!selectedProfile || !selectedDiceSet || pickedProfiles.has(selectedProfile) || nameError) return;
    let displayName = (customName.length >= 2 && customName.length <= 18) ? customName : selectedProfile;
    state.profile = displayName;
    state.baseProfile = selectedProfile; // store the picked profile for image lookup
    state.diceTheme = selectedDiceSet;
    localStorage.setItem("diceTheme", state.diceTheme);
    localStorage.setItem("customProfileName", customName);
    socket.emit("join_profile", {
      profile: displayName,
      base_profile: selectedProfile,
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
  // Custom name input events
  const customInput = document.getElementById("custom_profile_name");
  if (customInput) {
    customInput.addEventListener("input", function () {
      // Validate
      let val = customInput.value.trim();
      let error = "";
      if (val.length > 0 && (val.length < 2 || val.length > 18)) error = "Name must be 2-18 characters.";
      else if (val.length > 0 && joinedNames.has(val)) error = "That name is already taken.";
      document.getElementById("custom_name_error").textContent = error;
      document.getElementById("custom_name_error").style.display = error ? "block" : "none";
      updateJoinButton();
    });
    // Do not autofill previous custom name from localStorage
  }

  // --- Socket events ---
  socket.emit("request_profiles");
  socket.emit("reconnect_with_token", { token: state.playerToken });

  socket.on("available_profiles", (data) => {
    availableProfiles = data.profiles || [];
    availableDiceSets = data.dice_sets || ["default"];
    // pickedProfiles is updated by player_states event
    renderProfileGrid(availableProfiles);
    renderDiceSetGrid(availableDiceSets);
    // Auto-select previous choices if available
    if (state.profile && availableProfiles.some(p => p.name === state.profile) && !pickedProfiles.has(state.profile)) {
      selectProfile(state.profile);
    }
    if (state.diceTheme && availableDiceSets.includes(state.diceTheme)) {
      selectDiceSet(state.diceTheme);
    } else {
      selectDiceSet(availableDiceSets[0]);
    }
  });

  // Listen for player_states to update picked profiles and joined names (single handler)
  socket.on("player_states", (data) => {
    pickedProfiles = new Set();
    joinedNames = new Set();
    // Use base profile for cross-out logic, always from event
    let baseProfiles = data.base_profiles || {};
    (data.players || []).forEach((p) => {
      joinedNames.add(p.name);
      let base = baseProfiles[p.name] || p.name;
      pickedProfiles.add(base);
    });
    renderProfileGrid(availableProfiles);
    if (selectedProfile && pickedProfiles.has(selectedProfile)) {
      selectedProfile = null;
      updateJoinButton();
    }
    // Update ready/not-ready labels on player pills in the game UI
    state.playerStatuses = {};
    (data.players || []).forEach((p) => {
      state.playerStatuses[p.name] = p.status || "";
    });
    if (game.renderPlayers && state.lastState) {
      const displayPlayers = state.lastState.all_players || state.lastState.players || [];
      const themeMap = (state.lastState.dice_themes) || {};
      game.renderPlayers(displayPlayers, state.lastState.current_turn, {}, {}, themeMap);
    }
  });

  // Join button
  document.getElementById("join_button").onclick = joinProfile;

  // ...existing code...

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
      const isReady = !!data.is_ready;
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

  // (Removed duplicate player_states handler for clarity and safety)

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
