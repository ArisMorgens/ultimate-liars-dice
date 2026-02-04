const socket = io();
let profile = null;
let playerToken = null;
let lastState = null;
let playerStatuses = {};
let selectedBidCount = null;
let selectedBidValue = null;
let selectedBidIsStar = false;
let activePickerKey = null;
let hasLocalSelection = false;
let rematchModal = null;
let rematchYesButton = null;
let showingRevealedDice = false;  // Track if we're showing revealed dice during challenge
let revealedDice = {};  // Store revealed dice to display
let revealedLosses = {};  // Store losses to highlight dice

// Generate or retrieve persistent player token
function initializePlayerToken() {
  playerToken = localStorage.getItem("playerToken");
  if (!playerToken) {
    // Generate a new unique token
    playerToken = "player_" + Date.now() + "_" + Math.random().toString(36).substr(2, 9);
    localStorage.setItem("playerToken", playerToken);
  }
}

initializePlayerToken();

let diceTheme = localStorage.getItem("diceTheme") || "default";

// Helper function to format names (show "You" for current player)
function you(name) {
  return name === profile ? "You" : name;
}

rematchModal = document.getElementById("rematch_modal");
rematchYesButton = document.getElementById("rematch_yes");
rematchYesButton.addEventListener("click", () => {
  socket.emit("rematch_accept");
  rematchYesButton.disabled = true;
  rematchYesButton.textContent = "Waiting...";
});

document.addEventListener("click", (event) => {
  if (!lastState || !lastState.started || lastState.phase !== "bidding") {
    return;
  }
  const target = event.target;
  if (!(target instanceof Element)) {
    return;
  }
  const bidCell = target.closest(".bid-cell");
  if (!bidCell) {
    if (activePickerKey !== null) {
      activePickerKey = null;
      renderBiddingBoard(lastState);
    }
  }
});

const diceThemeSelect = document.getElementById("dice_theme");
if (diceThemeSelect) {
  diceThemeSelect.value = diceTheme;
  diceThemeSelect.addEventListener("change", () => {
    diceTheme = diceThemeSelect.value || "default";
    localStorage.setItem("diceTheme", diceTheme);
    if (lastState) {
      renderState(lastState);
    }
  });
}

// Request available profiles
socket.emit("request_profiles");

// Attempt auto-reconnect if token already has a profile
socket.emit("reconnect_with_token", { token: playerToken });

// Populate dropdown dynamically
socket.on("available_profiles", (data) => {
  const select = document.getElementById("profile");
  select.innerHTML = "";
  data.profiles.forEach(p => {
    const option = document.createElement("option");
    option.value = p.name;
    option.textContent = `${p.name} ${p.emoji || ""}`;
    select.appendChild(option);
  });

  const diceSelect = document.getElementById("dice_theme");
  if (diceSelect && data.dice_sets) {
    diceSelect.innerHTML = "";
    data.dice_sets.forEach(setName => {
      const option = document.createElement("option");
      option.value = setName;
      option.textContent = setName;
      if (setName === diceTheme) {
        option.selected = true;
      }
      diceSelect.appendChild(option);
    });
  }
});

// Join profile
function joinProfile() {
  profile = document.getElementById("profile").value;
  socket.emit("join_profile", {profile, token: playerToken, dice_theme: diceTheme});
  document.getElementById("profile_selection").style.display = "none";
  document.getElementById("game_ui").style.display = "block";
  // Display your profile
  document.getElementById("your_profile").textContent = profile;
  // Ensure Not Ready button is hidden initially
  document.querySelector("button[onclick='notReady()']").style.display = "none";
}

// Ready / Not Ready
function ready() { 
  socket.emit("ready");
  // Toggle button visibility
  document.querySelector("button[onclick='ready()']").style.display = "none";
  document.querySelector("button[onclick='notReady()']").style.display = "inline-block";
}
function notReady() { 
  socket.emit("not_ready");
  // Toggle button visibility
  document.querySelector("button[onclick='ready()']").style.display = "inline-block";
  document.querySelector("button[onclick='notReady()']").style.display = "none";
}

// Countdown
socket.on("countdown", (data) => {
  document.getElementById("log").textContent =
    "Game starts in " + data.remaining + "...";
});
socket.on("countdown_stopped", () => {
  document.getElementById("log").textContent = "Countdown stopped!";
});

// Bid made
socket.on("bid_made", (data) => {
  const bidderText = you(data.bidder);
  const diceImageUrl = diceImageSrc(data.value);
  const message = `Last bid: ${data.count} x <img class="dice-img" src="${diceImageUrl}" alt="${data.value}" style="width: 24px; height: 24px; vertical-align: middle;" /> by ${bidderText}`;
  document.getElementById("log").innerHTML = message;
});

// Game started
socket.on("game_started", (data) => {
  document.getElementById("log").textContent = "";
  document.getElementById("mode_controls").style.display = "none";
  document.querySelector("button[onclick='ready()']").style.display = "none";
  document.querySelector("button[onclick='notReady()']").style.display = "none";
  
  // Clear player status indicators (ready/not ready)
  playerStatuses = {};

  document.getElementById("turn").textContent =
    "Turn order: " + JSON.stringify(data.players) + "\n";
  updateTurnDisplay(data.turn);
  document.getElementById("selected_mode").textContent = data.bidding_mode;
  document.getElementById("selected_gatling").textContent = data.gatling ? "On" : "Off";
});

function diceImageSrc(value, themeOverride) {
  const theme = themeOverride || diceTheme || "default";
  return `/static/assets/dice/${theme}/${value}.png`;
}

function formatDice(dice, highlightCount = 0, themeOverride) {
  if (!dice || dice.length === 0) return "-";
  const total = dice.length;
  const highlightFrom = Math.max(0, total - (highlightCount || 0));
  return dice
    .map((value, index) => {
      const highlightClass = index >= highlightFrom ? " loss-highlight" : "";
      return `<img class="dice-img${highlightClass}" src="${diceImageSrc(value, themeOverride)}" alt="${value}" />`;
    })
    .join("");
}

function renderState(data) {
  if (!data) return;

  // When first player rolls after challenge, clear revealed dice
  if (data.phase === "roll" && data.has_rolled && showingRevealedDice) {
    showingRevealedDice = false;
    revealedDice = {};
    revealedLosses = {};
    // Clear challenge messages when new round starts
    const logEl = document.getElementById("log");
    if (!logEl.textContent.includes("Game starts in")) {
      logEl.textContent = "";
    }
  }

  updateTurnDisplay(data.current_turn);
  
  const phaseLabel = data.phase === "roll" ? "Rolling phase" : (data.phase === "bidding" ? "Bidding phase" : "Waiting...");
  document.getElementById("phase").textContent = phaseLabel;

  if (data.current_bid) {
    selectedBidCount = data.current_bid.count;
    selectedBidValue = data.current_bid.value;
    selectedBidIsStar = data.current_bid.value === 6;
    activePickerKey = null;
  } else {
    selectedBidCount = null;
    selectedBidValue = null;
    selectedBidIsStar = false;
    activePickerKey = null;
  }

  if (data.phase !== "bidding" || (data.current_bid && data.current_bid.bidder === profile)) {
    hasLocalSelection = false;
  }

  lastState = data;

  const wildNoteText = data.gatling ? "(Wild dice: Follow bidding sequence)" : "";
  document.getElementById("wild_note").textContent = wildNoteText;

  if (showingRevealedDice && profile && revealedDice[profile]) {
    const highlightCount = revealedLosses[profile] || 0;
    const theme = (lastState && lastState.dice_themes && lastState.dice_themes[profile]) || diceTheme;
    document.getElementById("your_dice").innerHTML = formatDice(revealedDice[profile], highlightCount, theme);
  } else {
    document.getElementById("your_dice").innerHTML = formatDice(data.your_dice);
  }

  const countsList = document.getElementById("dice_counts");
  countsList.innerHTML = "";
  Object.entries(data.dice_counts || {}).forEach(([name, count]) => {
    const li = document.createElement("li");
    li.textContent = `${name}: ${count}`;
    countsList.appendChild(li);
  });

  const isYourTurn = data.current_turn && profile && data.current_turn === profile;
  const canBid = data.phase === "bidding" && isYourTurn && !data.game_over;
  document.querySelector("button[onclick='makeBid()']").disabled = !canBid;
  document.querySelector("button[onclick='callLiar()']").disabled = !canBid;
  
  const rollButton = document.querySelector("button[onclick='roll()']");
  const hasDice = (data.dice_counts && data.dice_counts[profile] > 0) || false;
  rollButton.disabled = data.phase !== "roll" || data.has_rolled || data.game_over || !hasDice;

  if (data.game_over && data.winner && !showingRevealedDice) {
    document.getElementById("log").textContent = `Game over! Winner: ${data.winner}`;
  }

  const displayPlayers = data.all_players || data.players;
  const themeMap = data.dice_themes || {};
  renderPlayers(displayPlayers, data.current_turn, showingRevealedDice ? revealedDice : {}, showingRevealedDice ? revealedLosses : {}, themeMap);
  renderBiddingBoard(data);
}

function renderBiddingBoard(data) {
  const board = document.getElementById("bidding_board");
  const valuePicker = document.getElementById("value_picker");
  const state = data || lastState;
  
  board.innerHTML = "";
  valuePicker.innerHTML = "";

  // Show board during both roll and bidding phases (after game has started)
  if (!state || (state.phase !== "bidding" && state.phase !== "roll" && !showingRevealedDice)) {
    return;
  }

  // Check if it's the current player's turn and we're in bidding phase
  const isYourTurn = state.current_turn && profile && state.current_turn === profile;
  const canInteract = isYourTurn && state.phase === "bidding" && !showingRevealedDice;
  
  // Disable the board if it's not the current player's turn, not bidding phase, or showing revealed dice
  if (!canInteract) {
    board.style.opacity = "0.5";
    board.style.pointerEvents = "none";
  } else {
    board.style.opacity = "1";
    board.style.pointerEvents = "auto";
  }

  const maxDice = Object.values(state.dice_counts || {}).reduce((acc, v) => acc + v, 0);
  // Always build sequence for 20 dice to keep board shape consistent
  const sequence = buildBiddingSequence(state.joker_star, 20);
  const maxValue = state.joker_star ? 5 : 6;

  sequence.forEach((entry) => {
    const cell = document.createElement("div");
    cell.className = "bid-cell";
    cell.dataset.count = entry.count;
    cell.dataset.isStar = entry.isStar ? "1" : "0";
    const countLabel = document.createElement("div");
    countLabel.className = "bid-count";
    countLabel.textContent = entry.isStar ? `${entry.count}★` : `${entry.count}`;
    cell.appendChild(countLabel);

    const diceSlot = document.createElement("div");
    diceSlot.className = "bid-dice-slot";
    
    const isCurrentBid = state.current_bid
      && state.current_bid.count === entry.count
      && (state.current_bid.value === 6) === entry.isStar;

    const isSelectedBid = selectedBidCount === entry.count && selectedBidIsStar === entry.isStar;

    if (isSelectedBid || isCurrentBid) {
      const diceImg = document.createElement("img");
      diceImg.className = "bid-dice-img";
      const currentBidValue = state.current_bid ? state.current_bid.value : null;
      let valueToShow;
      if (isSelectedBid && selectedBidValue) {
        valueToShow = entry.isStar ? 6 : selectedBidValue;
      } else if (isCurrentBid) {
        valueToShow = currentBidValue;
      }
      if (valueToShow) {
        diceImg.src = diceImageSrc(valueToShow);
        diceImg.alt = entry.isStar ? "★" : `${valueToShow}`;
        if (isCurrentBid && hasLocalSelection && state.current_bid) {
          const isSameBoxSelection = selectedBidCount === state.current_bid.count
            && selectedBidIsStar === (state.current_bid.value === 6);
          if (!isSameBoxSelection) {
            diceImg.classList.add("faded-dice");
          }
        }
        diceSlot.appendChild(diceImg);
      }
    }
    cell.appendChild(diceSlot);

    if (isCurrentBid) {
      cell.classList.add("current-bid");
    }

    if (selectedBidCount === entry.count && selectedBidIsStar === entry.isStar) {
      cell.classList.add("selected");
    }
    
    // Determine if this bid box should be disabled
    let isInvalidBid = false;
    
    if (entry.count > maxDice) {
      isInvalidBid = true;
    } else if (state.current_bid) {
      const currentBidIndex = sequence.findIndex(s => 
        s.count === state.current_bid.count && s.isStar === (state.current_bid.value === 6)
      );
      const entryIndex = sequence.findIndex(s => 
        s.count === entry.count && s.isStar === entry.isStar
      );
      
      if (state.bidding_mode === "increase_count_only") {
        // In increase_count_only mode, enforce sequence order
        if (entryIndex < currentBidIndex) {
          isInvalidBid = true;
        } else if (entryIndex === currentBidIndex) {
          // Same box: allow if it's a star (show as current) or if it's a normal dice box (increase value via picker)
          isInvalidBid = false;
        }
      } else {
        // In standard mode, enforce sequence order but allow current bid box
        if (entryIndex < currentBidIndex) {
          isInvalidBid = true;
        } else if (entryIndex === currentBidIndex) {
          // Same box as current bid: always show it (don't grey out)
          isInvalidBid = false;
        }
      }
    }
    
    if (isInvalidBid) {
      cell.classList.add("disabled");
      cell.style.opacity = "0.3";
      cell.style.pointerEvents = "none";
    }

    cell.addEventListener("click", () => {
      if (!isInvalidBid && canInteract) {
        const key = `${entry.count}-${entry.isStar ? "1" : "0"}`;
        selectedBidCount = entry.count;
        selectedBidIsStar = entry.isStar;
        if (entry.isStar) {
          selectedBidValue = 6;
        } else {
          selectedBidValue = null;
        }
        activePickerKey = activePickerKey === key ? null : key;
        hasLocalSelection = true;
        renderBiddingBoard(state);
      }
    });

    const entryKey = `${entry.count}-${entry.isStar ? "1" : "0"}`;
    if (activePickerKey === entryKey && !entry.isStar && canInteract) {
      const picker = document.createElement("div");
      picker.className = "dice-picker";

      for (let v = 1; v <= maxValue; v += 1) {
        // Determine if this dice choice should be disabled
        let isDiceChoiceDisabled = false;
        
        if (state.current_bid && state.current_bid.count === entry.count && !state.current_bid.isStar) {
          if (state.bidding_mode === "increase_count_only") {
            // In increase_count_only mode, disable all dice on the same count as current bid
            isDiceChoiceDisabled = true;
          } else {
            // In standard mode, disable dice values <= current bid value on same count
            if (v <= state.current_bid.value) {
              isDiceChoiceDisabled = true;
            }
          }
        }
        
        const choice = document.createElement("button");
        choice.type = "button";
        choice.className = "dice-choice";
        if (selectedBidValue === v) {
          choice.classList.add("selected");
        }
        
        if (isDiceChoiceDisabled) {
          choice.classList.add("disabled");
          choice.style.opacity = "0.3";
          choice.style.pointerEvents = "none";
        }

        const img = document.createElement("img");
        img.className = "dice-choice-img";
        img.src = diceImageSrc(v);
        img.alt = `${v}`;
        choice.appendChild(img);

        const label = document.createElement("div");
        label.className = "dice-choice-label";
        label.textContent = `${v}`;
        choice.appendChild(label);

        choice.addEventListener("click", (event) => {
          if (!isDiceChoiceDisabled) {
            event.stopPropagation();
            selectedBidValue = v;
            activePickerKey = null;
            hasLocalSelection = true;
            renderBiddingBoard(state);
          }
        });
        picker.appendChild(choice);
      }

      cell.appendChild(picker);
    }

    board.appendChild(cell);
  });

  if (selectedBidCount === null) {
    return;
  }

  if (selectedBidIsStar) {
    return;
  }
}

function buildBiddingSequence(useWild, maxDice) {
  if (!useWild) {
    const result = [];
    for (let i = 1; i <= maxDice; i += 1) {
      result.push({ count: i, isStar: false });
    }
    return result;
  }

  const sequence = [];
  let normalCount = 1;
  let groupNum = 1;

  while (normalCount <= maxDice) {
    if (groupNum === 1) {
      sequence.push({ count: normalCount, isStar: false });
      normalCount += 1;
      sequence.push({ count: groupNum, isStar: true });
    } else {
      sequence.push({ count: normalCount, isStar: false });
      normalCount += 1;
      if (normalCount <= maxDice) {
        sequence.push({ count: normalCount, isStar: false });
        normalCount += 1;
      }
      sequence.push({ count: groupNum, isStar: true });
    }
    groupNum += 1;
  }

  // Remove the last star entry if it exists
  if (sequence.length > 0 && sequence[sequence.length - 1].isStar) {
    sequence.pop();
  }

  return sequence;
}

function renderPlayers(players, currentPlayerProfile, allDice = {}, lossMap = {}, themeMap = {}) {
  const tableTop = document.getElementById("table_top");
  tableTop.innerHTML = "";

  if (!players || players.length === 0) {
    return;
  }

  players.forEach((name) => {
    const pill = document.createElement("div");
    pill.className = "player-pill";
    if (name === currentPlayerProfile) {
      pill.classList.add("current");
    }
    const isYou = profile && name === profile;
    if (isYou) {
      pill.classList.add("you");
    }
    const status = playerStatuses[name] ? playerStatuses[name] : "";
    const label = isYou ? "You" : name;
    
    // Add profile image if available
    const profileImage = lastState && lastState.profile_images && lastState.profile_images[name];
    if (profileImage) {
      const img = document.createElement("img");
      img.src = profileImage;
      img.className = "profile-img";
      img.alt = name;
      pill.appendChild(img);
    }
    
    // Add label
    const labelSpan = document.createElement("span");
    labelSpan.className = "player-label";
    labelSpan.textContent = label + status;
    pill.appendChild(labelSpan);
    
    // Add last bid (reserve space even when empty)
    const bidDiv = document.createElement("div");
    bidDiv.className = "player-last-bid";
    const lastBid = lastState && lastState.player_last_bids && lastState.player_last_bids[name];
    if (lastBid) {
      const labelSpan = document.createElement("span");
      labelSpan.className = "player-last-bid-label";
      labelSpan.textContent = "Last bid:";

      const countSpan = document.createElement("span");
      countSpan.className = "player-last-bid-count";
      countSpan.textContent = `${lastBid.count} x`;

      const theme = (lastState && lastState.dice_themes && lastState.dice_themes[name]) || diceTheme;
      const valueImg = document.createElement("img");
      valueImg.className = "player-last-bid-dice";
      valueImg.alt = `${lastBid.value}`;
      valueImg.src = diceImageSrc(lastBid.value, theme);

      bidDiv.appendChild(labelSpan);
      bidDiv.appendChild(countSpan);
      bidDiv.appendChild(valueImg);
    } else {
      bidDiv.classList.add("is-empty");
      bidDiv.innerHTML = "&nbsp;";
    }
    pill.appendChild(bidDiv);
    
    // Show dice for all players if provided (during challenge resolution)
    const diceStr = allDice[name] ? formatDice(allDice[name], lossMap[name], themeMap[name]) : "";
    if (diceStr) {
      const diceRow = document.createElement("div");
      diceRow.className = "dice-row";
      diceRow.innerHTML = diceStr;
      pill.appendChild(diceRow);
    } else {
      // Show ? dice equal to player's current dice count
      const diceCount = lastState && lastState.dice_counts && lastState.dice_counts[name] ? lastState.dice_counts[name] : 0;
      if (diceCount > 0) {
        const diceRow = document.createElement("div");
        diceRow.className = "dice-row";
        const theme = (lastState && lastState.dice_themes && lastState.dice_themes[name]) || diceTheme;
        for (let i = 0; i < diceCount; i++) {
          const img = document.createElement("img");
          img.className = "dice-img";
          img.alt = "?";
          img.src = `/static/assets/dice/${theme}/%3F.png`;
          diceRow.appendChild(img);
        }
        pill.appendChild(diceRow);
      }
    }
    
    tableTop.appendChild(pill);
  });

  const yourDiceDisplay = document.getElementById("your_dice_display");
  const yourDiceLabel = document.getElementById("your_dice_label");
  // Show only the current player's own dice (after they've rolled or during challenge)
  const hasRolled = lastState && lastState.has_rolled;
  const hasDiceToShow = (lastState && lastState.your_dice && lastState.your_dice.length > 0) || Object.keys(allDice).length > 0;
  
  if (profile && hasDiceToShow && (hasRolled || Object.keys(allDice).length > 0)) {
    // Prefer allDice if provided (during challenge resolution), otherwise use lastState
    const yourTheme = themeMap[profile] || (lastState && lastState.dice_themes ? lastState.dice_themes[profile] : undefined) || diceTheme;
    const yourDiceDisplay = allDice[profile] ? formatDice(allDice[profile], lossMap[profile], yourTheme) : (lastState && lastState.your_dice ? formatDice(lastState.your_dice, 0, yourTheme) : "");
    document.getElementById("your_dice_display").innerHTML = yourDiceDisplay;
    yourDiceLabel.style.display = "block";
  } else {
    document.getElementById("your_dice_display").innerHTML = "";
    yourDiceLabel.style.display = "none";
  }
}

// State updates
socket.on("state", (data) => {
  renderState(data);
});

// Turn updates
socket.on("turn_update", (data) => {
  updateTurnDisplay(data.current_turn);
  // Clear only countdown messages (challenge messages should persist)
  const logEl = document.getElementById("log");
  if (logEl.textContent.includes("Game starts in") || logEl.textContent.includes("Countdown stopped")) {
    logEl.textContent = "";
  }
});

// Helper function to display turn with "Your turn" if applicable
function updateTurnDisplay(currentPlayerProfile) {
  let turnText;
  if (currentPlayerProfile && profile && currentPlayerProfile === profile) {
    turnText = "Your turn";
  } else if (currentPlayerProfile) {
    turnText = currentPlayerProfile + "'s turn";
  } else {
    turnText = "Waiting...";
  }
  document.getElementById("turn").textContent = turnText;
}

// Errors
socket.on("error", (data) => { alert(data.msg); });

// Bidding mode selection
function setMode() {
  const mode = document.getElementById("mode").value;
  socket.emit("set_mode", {mode});
}
document.getElementById("mode").addEventListener("change", setMode);
socket.on("mode_set", (data) => {
  document.getElementById("selected_mode").textContent = data.mode;
});

function setGatling() {
  const enabled = document.getElementById("gatling").checked;
  socket.emit("set_gatling", { enabled });
}
document.getElementById("gatling").addEventListener("change", setGatling);
socket.on("gatling_set", (data) => {
  document.getElementById("selected_gatling").textContent = data.enabled ? "On" : "Off";
  document.getElementById("gatling").checked = !!data.enabled;
});

// Reconnect state
socket.on("reconnect_state", (data) => {
  document.getElementById("your_profile").textContent = data.profile;
  profile = data.profile;
  if (data.state && data.state.dice_themes && data.state.dice_themes[profile]) {
    diceTheme = data.state.dice_themes[profile];
    localStorage.setItem("diceTheme", diceTheme);
    const diceSelect = document.getElementById("dice_theme");
    if (diceSelect) {
      diceSelect.value = diceTheme;
    }
  }
  document.getElementById("profile_selection").style.display = "none";
  document.getElementById("game_ui").style.display = "block";
  if (data.state) {
    renderState(data.state);
  }
  if (data.state && data.state.started) {
    document.getElementById("mode_controls").style.display = "none";
    document.querySelector("button[onclick='ready()']").style.display = "none";
    document.querySelector("button[onclick='notReady()']").style.display = "none";
    document.getElementById("selected_mode").textContent = data.state.bidding_mode;
    document.getElementById("selected_gatling").textContent = data.state.gatling ? "On" : "Off";
  } else {
    document.getElementById("mode_controls").style.display = data.is_creator ? "block" : "none";
    document.getElementById("selected_mode").textContent = (data.state && data.state.bidding_mode) || "None";
    document.getElementById("selected_gatling").textContent = (data.state && data.state.gatling) ? "On" : "Off";
    document.getElementById("gatling").checked = !!(data.state && data.state.gatling);
  }
});

// If no profile assigned to token, keep profile selection visible
socket.on("no_profile", () => {
  document.getElementById("profile_selection").style.display = "block";
  document.getElementById("game_ui").style.display = "none";
});

socket.on("player_states", (data) => {
  playerStatuses = {};
  data.players.forEach(p => {
    const hideStatus = lastState && lastState.started;
    playerStatuses[p.name] = hideStatus ? "" : (p.status || "");
  });
  if (lastState) {
    renderPlayers(lastState.players, lastState.current_turn);
  }
});

function makeBid() {
  if (!selectedBidCount || !selectedBidValue) {
    alert("Select a count and value first.");
    return;
  }
  socket.emit("make_bid", { count: selectedBidCount, value: selectedBidValue });
}

function callLiar() {
  socket.emit("call_liar");
}

function roll() {
  socket.emit("roll");
}

socket.on("round_result", (data) => {
  const diceImageUrl = diceImageSrc(data.bid.value);
  const challengerText = you(data.challenger);
  const bidderText = you(data.bidder);
  const losses = data.losses || {};
  const lossParts = Object.entries(losses).map(([name, count]) => {
    const label = you(name);
    const lossText = count === 1 ? "1 die" : `${count} dice`;
    const loseVerb = label === "You" ? "lose" : "loses";
    return `${label} ${loseVerb} ${lossText}`;
  });
  const lossMessage = lossParts.length ? lossParts.join(". ") + "." : "";
  const eliminatedNames = (data.eliminated || []).map(you);
  const eliminatedText = eliminatedNames.length ? ` ${eliminatedNames.join(", ")} ${eliminatedNames.length === 1 ? "is" : "are"} eliminated.` : "";
  const message = `${challengerText} challenged ${bidderText}. Bid was ${data.bid.count} x <img class="dice-img" src="${diceImageUrl}" alt="${data.bid.value}" style="width: 24px; height: 24px; vertical-align: middle;" />. Actual: ${data.actual}. ${lossMessage}`;
  document.getElementById("log").innerHTML = message + eliminatedText;
  
  // Show all revealed dice during challenge resolution
  if (data.all_dice && lastState) {
    showingRevealedDice = true;
    // Store revealed dice globally so they persist through state updates
    revealedDice = { ...data.all_dice };
    revealedLosses = { ...(data.losses || {}) };
    const displayPlayers = (lastState && lastState.all_players) ? lastState.all_players : lastState.players;
    const themeMap = data.dice_themes || (lastState && lastState.dice_themes) || {};
    renderPlayers(displayPlayers, lastState.current_turn, data.all_dice, revealedLosses, themeMap);
    
    // Re-render the bidding board to keep it visible during challenge
    renderBiddingBoard(lastState);
    
    // Also update your dice display with revealed dice
    const yourDiceDisplay = document.getElementById("your_dice_display");
    if (profile && data.all_dice[profile]) {
      const highlightCount = revealedLosses[profile] || 0;
      const themeMap = data.dice_themes || (lastState && lastState.dice_themes) || {};
      const yourTheme = themeMap[profile] || diceTheme;
      yourDiceDisplay.innerHTML = formatDice(data.all_dice[profile], highlightCount, yourTheme);
    }
    
    // Dice will stay visible until players roll in the next phase
  }
});

socket.on("game_over", (data) => {
  document.getElementById("log").textContent = `Game over! Winner: ${data.winner}`;
  rematchModal.style.display = "flex";
  rematchYesButton.disabled = false;
  rematchYesButton.textContent = "Yes";
});

socket.on("rematch_reset", (data) => {
  // Reset revealed dice flags
  showingRevealedDice = false;
  revealedDice = {};
  revealedLosses = {};
  
  // Reset rematch button state
  rematchYesButton.disabled = false;
  rematchYesButton.textContent = "Yes";
  
  // Hide rematch modal
  rematchModal.style.display = "none";
  
  // Reset to lobby view - only show mode controls if creator
  document.getElementById("mode_controls").style.display = data.is_creator ? "block" : "none";
  // Show Ready button, hide Not Ready button (everyone starts not ready)
  document.querySelector("button[onclick='ready()']").style.display = "inline-block";
  document.querySelector("button[onclick='notReady()']").style.display = "none";
  document.getElementById("selected_mode").textContent = data.bidding_mode || "None";
  document.getElementById("selected_gatling").textContent = data.gatling ? "On" : "Off";
  
  // Clear game UI elements
  document.getElementById("log").textContent = "";
  document.getElementById("countdown").textContent = "";
  document.getElementById("table_top").innerHTML = "";
  document.getElementById("current_player_area").innerHTML = "";
  document.getElementById("bidding_board_container").style.display = "none";
  
  // Update player list for lobby
  if (data.players) {
    // Populate playerStatuses for consistency
    playerStatuses = {};
    
    const playersList = document.getElementById("players_list");
    playersList.innerHTML = "";
    data.players.forEach(p => {
      playerStatuses[p.name] = p.status || "";
      const li = document.createElement("li");
      li.textContent = p.name + (p.status || "");
      playersList.appendChild(li);
    });
  }
});
