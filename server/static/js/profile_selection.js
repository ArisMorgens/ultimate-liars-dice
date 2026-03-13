
(function () {
  const { socket, state, game } = window.App;

  let selectedProfile = null;
  let selectedDiceSet = null;
  let availableProfiles = [];
  let availableDiceSets = [];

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
        card.onclick = () => { selectProfile(p.name); };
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

      card.onclick = () => { selectDiceSet(setName); };
      card.onkeydown = (e) => {
        if (e.key === "Enter" || e.key === " ") selectDiceSet(setName);
      };

      grid.appendChild(card);
    });
  }

  function selectProfile(name) {
    selectedProfile = name;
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
    state.baseProfile = selectedProfile;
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
    if (profileSelection) profileSelection.style.display = "none";
    const gameUi = document.getElementById("game_ui");
    if (gameUi) gameUi.style.display = "block";
    document.body.classList.add("in-game");

    const actionReady = document.getElementById("action_ready");
    if (actionReady) {
      actionReady.textContent = "Ready";
      actionReady.onclick = window.ready;
    }

    if (game.updateActionBar) game.updateActionBar({ started: false });
  }

  // Custom name input validation
  const customInput = document.getElementById("custom_profile_name");
  if (customInput) {
    customInput.addEventListener("input", function () {
      let val = customInput.value.trim();
      let error = "";
      if (val.length > 0 && (val.length < 2 || val.length > 18)) error = "Name must be 2-18 characters.";
      else if (val.length > 0 && joinedNames.has(val)) error = "That name is already taken.";
      document.getElementById("custom_name_error").textContent = error;
      document.getElementById("custom_name_error").style.display = error ? "block" : "none";
      updateJoinButton();
    });
  }

  document.getElementById("join_button").onclick = joinProfile;

  // --- Socket events ---
  socket.emit("request_profiles");
  socket.emit("reconnect_with_token", { token: state.playerToken });

  socket.on("available_profiles", (data) => {
    availableProfiles = data.profiles || [];
    availableDiceSets = data.dice_sets || ["default"];
    renderProfileGrid(availableProfiles);
    renderDiceSetGrid(availableDiceSets);
    if (state.profile && availableProfiles.some(p => p.name === state.profile) && !pickedProfiles.has(state.profile)) {
      selectProfile(state.profile);
    }
    if (state.diceTheme && availableDiceSets.includes(state.diceTheme)) {
      selectDiceSet(state.diceTheme);
    } else {
      selectDiceSet(availableDiceSets[0]);
    }
  });

  // Update picked profiles so the grid shows who has already joined
  socket.on("player_states", (data) => {
    pickedProfiles = new Set();
    joinedNames = new Set();
    const baseProfiles = data.base_profiles || {};
    (data.players || []).forEach((p) => {
      joinedNames.add(p.name);
      pickedProfiles.add(baseProfiles[p.name] || p.name);
    });
    renderProfileGrid(availableProfiles);
    if (selectedProfile && pickedProfiles.has(selectedProfile)) {
      selectedProfile = null;
      updateJoinButton();
    }
    const lobbyCount = document.getElementById("lobby_count");
    if (lobbyCount) lobbyCount.textContent = (data.players || []).length;
  });

  socket.on("no_profile", () => {
    const profileSelection = document.getElementById("profile_selection");
    if (profileSelection) profileSelection.style.display = "block";
    const gameUi = document.getElementById("game_ui");
    if (gameUi) gameUi.style.display = "none";
    document.body.classList.remove("in-game");

    if (game.updateActionBar) game.updateActionBar({ started: false });
  });

  window.joinProfile = joinProfile;
})();
