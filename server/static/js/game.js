(function () {
  const { socket, state, helpers, game } = window.App;

  const _sounds = {};
  function playSound(name) {
    if (!_sounds[name]) {
      _sounds[name] = new Audio(`/static/assets/sounds/${name}.mp3`);
    }
    _sounds[name].currentTime = 0;
    const sfxEl = document.getElementById("vol_sfx");
    _sounds[name].volume = sfxEl ? Number(sfxEl.value) / 100 : 0.8;
    _sounds[name].play().catch(() => {});
  }

  const rematchModal = document.getElementById("rematch_modal");
  const rematchYesButton = document.getElementById("rematch_yes");

  if (rematchYesButton) {
    rematchYesButton.addEventListener("click", () => {
      socket.emit("rematch_accept");
      rematchYesButton.disabled = true;
      rematchYesButton.textContent = "Waiting...";
    });
  }

  document.addEventListener("click", (event) => {
    if (!state.lastState || !state.lastState.started || state.lastState.phase !== "bidding") {
      return;
    }
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }
    const bidCell = target.closest(".bid-cell");
    if (!bidCell && state.activePickerKey !== null) {
      state.activePickerKey = null;
      renderBiddingBoard(state.lastState);
    }
  });

  socket.on("bid_made", (data) => {
    const bidderText = helpers.you(data.bidder);
    const diceImageUrl = helpers.diceImageSrc(data.value);
    const message = `Last bid: ${data.count} x <img class="dice-img" src="${diceImageUrl}" alt="${data.value}" style="width: 24px; height: 24px; vertical-align: middle;" /> by ${bidderText}`;
    const logEl = document.getElementById("log");
    if (logEl) {
      logEl.innerHTML = message;
    }
  });

  socket.on("game_started", (data) => {
    const logEl = document.getElementById("log");
    if (logEl) {
      logEl.textContent = "";
    }
    const lobbyVoteControls = document.getElementById("lobby_vote_controls");
    if (lobbyVoteControls) lobbyVoteControls.style.display = "none";
    const gameInfo = document.getElementById("game_info");
    if (gameInfo) gameInfo.style.display = "block";
    state.playerStatuses = {};

    const turnEl = document.getElementById("turn");
    if (turnEl) {
      turnEl.textContent = "Turn order: " + JSON.stringify(data.players) + "\n";
    }
    helpers.updateTurnDisplay(data.turn);

    const selectedMode = document.getElementById("selected_mode");
    if (selectedMode) {
      selectedMode.textContent = data.bidding_mode;
    }
    const selectedGatling = document.getElementById("selected_gatling");
    if (selectedGatling) {
      selectedGatling.textContent = data.gatling ? "On" : "Off";
    }

    updateActionBar({ started: true, phase: "roll", game_over: false });
  });

  function updateActionBar(stateData) {
    const readyButton = document.getElementById("action_ready");
    const rollButton = document.getElementById("action_roll");
    const makeBidButton = document.getElementById("action_make_bid");
    const callLiarButton = document.getElementById("action_call_liar");
    const changeProfileButton = document.getElementById("action_exit_lobby");

    if (!readyButton || !rollButton || !makeBidButton || !callLiarButton) {
      return;
    }

    const hideAll = () => {
      readyButton.classList.add("is-hidden");
      rollButton.classList.add("is-hidden");
      makeBidButton.classList.add("is-hidden");
      callLiarButton.classList.add("is-hidden");
      if (changeProfileButton) changeProfileButton.classList.add("is-hidden");
    };

    hideAll();

    if (!stateData || !stateData.started) {
      readyButton.classList.remove("is-hidden");
      if (changeProfileButton) changeProfileButton.classList.remove("is-hidden");
      return;
    }

    if (stateData.is_spectator) {
      // Spectators can only watch — no action buttons shown
      return;
    }

    if (stateData.game_over || state.isGameOver) {
      document.body.classList.add("game-over");
      return;
    }
    document.body.classList.remove("game-over");

    if (stateData.phase === "roll") {
      rollButton.classList.remove("is-hidden");
      const hasDice = (stateData.dice_counts && stateData.dice_counts[state.profile] > 0) || false;
      rollButton.disabled = stateData.has_rolled || !hasDice;
      return;
    }

    if (stateData.phase === "bidding") {
      const isYourTurn =
        stateData.current_turn && state.profile && stateData.current_turn === state.profile;
      const hasCurrentBid = stateData.current_bid !== null;
      
      // Make Bid: enabled when you have a valid new selection
      // - Opening bid: need both count and value selected
      // - Raising bid: need a different selection from current bid
      const hasValidBid = !!(state.selectedBidCount && state.selectedBidValue);
      const canMakeBid = isYourTurn && (!hasCurrentBid ? hasValidBid : state.hasLocalSelection);
      makeBidButton.disabled = !canMakeBid;
      
      // Call Liar: enabled when it's your turn and there's a bid to challenge
      callLiarButton.disabled = !(isYourTurn && hasCurrentBid);
      
      makeBidButton.classList.remove("is-hidden");
      callLiarButton.classList.remove("is-hidden");
    }
  }

  function renderState(data) {
    if (!data) return;

    const isEliminated = state.profile && data.dice_counts && data.dice_counts[state.profile] === 0;
    if (data.phase === "roll" && data.has_rolled && state.showingRevealedDice) {
      // Active player has rolled — clear revealed dice and show ? for the new round
      state.showingRevealedDice = false;
      state.revealedDice = {};
      state.revealedLosses = {};
      const logEl = document.getElementById("log");
      if (logEl && !logEl.textContent.includes("Game starts in")) {
        logEl.textContent = "";
      }
    }
    if (data.phase === "bidding" && (isEliminated || data.is_spectator) && state.showingRevealedDice) {
      // Eliminated players and mid-game spectators: once all active players have rolled
      // (bidding starts), switch from the previous round's revealed dice to ? dice
      state.showingRevealedDice = false;
      state.revealedDice = {};
      state.revealedLosses = {};
    }

    helpers.updateTurnDisplay(data.current_turn);

    const phaseLabel =
      data.phase === "roll"
        ? "Rolling phase"
        : data.phase === "bidding"
          ? "Bidding phase"
          : "Waiting...";
    const phaseEl = document.getElementById("phase");
    if (phaseEl) {
      phaseEl.textContent = phaseLabel;
    }

    if (data.current_bid) {
      state.selectedBidCount = data.current_bid.count;
      state.selectedBidValue = data.current_bid.value;
      state.selectedBidIsStar = data.current_bid.value === 6;
      state.activePickerKey = null;
    } else {
      state.selectedBidCount = null;
      state.selectedBidValue = null;
      state.selectedBidIsStar = false;
      state.activePickerKey = null;
    }

    const isYourTurn = data.current_turn && state.profile && data.current_turn === state.profile;
    if (data.phase !== "bidding" || !isYourTurn) {
      state.hasLocalSelection = false;
    }

    state.lastState = data;

    // Preload profile images into the browser cache on first receipt
    if (data.profile_images) {
      Object.values(data.profile_images).forEach((url) => {
        if (url && !state._preloadedImages) state._preloadedImages = {};
        if (url && !state._preloadedImages[url]) {
          state._preloadedImages[url] = true;
          new Image().src = url;
        }
      });
    }

    const wildNote = document.getElementById("wild_note");
    if (wildNote) {
      wildNote.textContent = data.gatling ? "(Wild dice: Follow bidding sequence)" : "";
    }

    const yourDiceEl = document.getElementById("your_dice");
    if (yourDiceEl) {
      if (state.showingRevealedDice && state.profile && state.revealedDice[state.profile]) {
        const highlightCount = state.revealedLosses[state.profile] || 0;
        const theme =
          (state.lastState && state.lastState.dice_themes && state.lastState.dice_themes[state.profile]) ||
          state.diceTheme;
        yourDiceEl.innerHTML = helpers.formatDice(
          state.revealedDice[state.profile],
          highlightCount,
          theme
        );
      } else {
        yourDiceEl.innerHTML = helpers.formatDice(data.your_dice);
      }
    }

    const countsList = document.getElementById("dice_counts");
    if (countsList) {
      countsList.innerHTML = "";
      Object.entries(data.dice_counts || {}).forEach(([name, count]) => {
        const li = document.createElement("li");
        li.textContent = `${name}: ${count}`;
        countsList.appendChild(li);
      });
    }

    updateActionBar(data);

    if (data.game_over && data.winner && !state.showingRevealedDice) {
      const logEl = document.getElementById("log");
      if (logEl) {
        logEl.textContent = `Game over! Winner: ${data.winner}`;
      }
    }

    const displayPlayers = data.all_players || data.players;
    const themeMap = data.dice_themes || {};
    renderPlayers(
      displayPlayers,
      data.current_turn,
      state.showingRevealedDice ? state.revealedDice : {},
      state.showingRevealedDice ? state.revealedLosses : {},
      themeMap
    );
    renderSpectators(data.spectators || [], data.profile_images || {});
    renderBiddingBoard(data);
  }

  function renderBiddingBoard(data) {
    const board = document.getElementById("bidding_board");
    const valuePicker = document.getElementById("value_picker");
    const currentState = data || state.lastState;

    if (!board || !valuePicker) {
      return;
    }

    board.innerHTML = "";
    valuePicker.innerHTML = "";

    if (
      !currentState ||
      (currentState.phase !== "bidding" && currentState.phase !== "roll" && !state.showingRevealedDice)
    ) {
      return;
    }

    const isYourTurn =
      currentState.current_turn && state.profile && currentState.current_turn === state.profile;
    const canInteract = isYourTurn && currentState.phase === "bidding" && !state.showingRevealedDice;

    if (!canInteract) {
      board.style.opacity = "0.5";
      board.style.pointerEvents = "none";
    } else {
      board.style.opacity = "1";
      board.style.pointerEvents = "auto";
    }

    const maxDice = Object.values(currentState.dice_counts || {}).reduce((acc, v) => acc + v, 0);
    const sequence = helpers.buildBiddingSequence(currentState.joker_star, 20);
    const maxValue = currentState.joker_star ? 5 : 6;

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

      const isCurrentBid =
        currentState.current_bid &&
        currentState.current_bid.count === entry.count &&
        (currentState.current_bid.value === 6) === entry.isStar;

      const isSelectedBid =
        state.selectedBidCount === entry.count && state.selectedBidIsStar === entry.isStar;

      if (isSelectedBid || isCurrentBid) {
        const diceImg = document.createElement("img");
        diceImg.className = "bid-dice-img";
        const currentBidValue = currentState.current_bid ? currentState.current_bid.value : null;
        let valueToShow;
        if (isSelectedBid && state.selectedBidValue) {
          valueToShow = entry.isStar ? 6 : state.selectedBidValue;
        } else if (isCurrentBid) {
          valueToShow = currentBidValue;
        }
        if (valueToShow) {
          diceImg.src = helpers.diceImageSrc(valueToShow);
          diceImg.alt = entry.isStar ? "★" : `${valueToShow}`;
          if (isCurrentBid && state.hasLocalSelection && currentState.current_bid) {
            const isSameBoxSelection =
              state.selectedBidCount === currentState.current_bid.count &&
              state.selectedBidIsStar === (currentState.current_bid.value === 6);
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

      if (state.selectedBidCount === entry.count && state.selectedBidIsStar === entry.isStar) {
        cell.classList.add("selected");
      }

      let isInvalidBid = false;

      if (entry.count > maxDice) {
        isInvalidBid = true;
      } else if (currentState.current_bid) {
        const currentBidIsStar = currentState.current_bid.value === 6;
        const currentBidIndex = sequence.findIndex(
          (s) => s.count === currentState.current_bid.count && s.isStar === currentBidIsStar
        );
        const entryIndex = sequence.findIndex((s) => s.count === entry.count && s.isStar === entry.isStar);

        if (currentState.bidding_mode === "increase_count_only") {
          if (entryIndex <= currentBidIndex) {
            isInvalidBid = true;
          }
        } else {
          if (entryIndex < currentBidIndex) {
            isInvalidBid = true;
          } else if (entryIndex === currentBidIndex) {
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
          playSound("pop_sound");
          const key = `${entry.count}-${entry.isStar ? "1" : "0"}`;
          const wasActive = state.activePickerKey === key;
          
          state.selectedBidCount = entry.count;
          state.selectedBidIsStar = entry.isStar;
          if (entry.isStar) {
            state.selectedBidValue = 6;
          } else {
            state.selectedBidValue = null;
          }
          state.activePickerKey = wasActive ? null : key;
          
          // If we're toggling off (deselecting), clear the local selection
          if (wasActive) {
            state.hasLocalSelection = false;
          } else {
            // Only count as a selection if it's different from current bid AND has a complete value
            const isDifferentFromCurrent = !isCurrentBid;
            const hasCompleteSelection = entry.isStar || state.selectedBidValue !== null;
            if (isDifferentFromCurrent && hasCompleteSelection) {
              state.hasLocalSelection = true;
            } else {
              state.hasLocalSelection = false;
            }
          }
          
          renderBiddingBoard(currentState);
          updateActionBar(currentState);
        }
      });

      const entryKey = `${entry.count}-${entry.isStar ? "1" : "0"}`;
      if (state.activePickerKey === entryKey && !entry.isStar && canInteract) {
        const picker = document.createElement("div");
        picker.className = "dice-picker";

        for (let v = 1; v <= maxValue; v += 1) {
          let isDiceChoiceDisabled = false;

          if (currentState.current_bid && currentState.current_bid.count === entry.count && !currentState.current_bid.isStar) {
            if (currentState.bidding_mode === "increase_count_only") {
              isDiceChoiceDisabled = true;
            } else if (v <= currentState.current_bid.value) {
              isDiceChoiceDisabled = true;
            }
          }

          const choice = document.createElement("button");
          choice.type = "button";
          choice.className = "dice-choice";
          if (state.selectedBidValue === v) {
            choice.classList.add("selected");
          }

          if (isDiceChoiceDisabled) {
            choice.classList.add("disabled");
            choice.style.opacity = "0.3";
            choice.style.pointerEvents = "none";
          }

          const img = document.createElement("img");
          img.className = "dice-choice-img";
          img.src = helpers.diceImageSrc(v);
          img.alt = `${v}`;
          choice.appendChild(img);

          const label = document.createElement("div");
          label.className = "dice-choice-label";
          label.textContent = `${v}`;
          choice.appendChild(label);

          choice.addEventListener("click", (event) => {
            if (!isDiceChoiceDisabled) {
              playSound("pop_sound");
              event.stopPropagation();
              state.selectedBidValue = v;
              state.activePickerKey = null;
              state.hasLocalSelection = true;
              renderBiddingBoard(currentState);
              updateActionBar(currentState);
            }
          });
          picker.appendChild(choice);
        }

        cell.appendChild(picker);
      }

      board.appendChild(cell);
    });
  }

  function setupDiceDragAndDrop() {
    const yourDiceDisplay = document.getElementById("your_dice_display");
    if (!yourDiceDisplay) return;

    const diceImages = yourDiceDisplay.querySelectorAll(".dice-img[draggable='true']");
    let draggedIndex = null;

    diceImages.forEach((img) => {
      img.addEventListener("dragstart", (e) => {
        draggedIndex = parseInt(e.target.dataset.diceIndex);
        e.target.style.opacity = "0.5";
        e.dataTransfer.effectAllowed = "move";
      });

      img.addEventListener("dragend", (e) => {
        e.target.style.opacity = "";
      });

      img.addEventListener("dragenter", (e) => {
        if (draggedIndex !== null && parseInt(e.target.dataset.diceIndex) !== draggedIndex) {
          e.target.classList.add("drag-over");
        }
      });

      img.addEventListener("dragleave", (e) => {
        e.target.classList.remove("drag-over");
      });

      img.addEventListener("dragover", (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
      });

      img.addEventListener("drop", (e) => {
        e.preventDefault();
        e.target.classList.remove("drag-over");
        const dropIndex = parseInt(e.target.dataset.diceIndex);
        if (draggedIndex !== null && draggedIndex !== dropIndex) {
          playSound("pop_sound");
          // Swap positions in the diceOrder array
          [state.diceOrder[draggedIndex], state.diceOrder[dropIndex]] =
            [state.diceOrder[dropIndex], state.diceOrder[draggedIndex]];
          
          // Re-render
          renderState(state.lastState);
        }
      });
    });
  }

  function renderPlayers(players, currentPlayerProfile, allDice = {}, lossMap = {}, themeMap = {}) {
    const tableTop = document.getElementById("table_top");
    if (!tableTop) {
      return;
    }
    tableTop.innerHTML = "";

    if (!players || players.length === 0) {
      return;
    }

    players.forEach((name) => {
      // Prefetch emotes for each profile (cached in state.profileEmotes)
      state.profileEmotes = state.profileEmotes || {};
      if (!state.profileEmotes[name]) {
        fetch(`/profile_emotes/${encodeURIComponent(name)}`)
          .then((res) => (res.ok ? res.json() : {}))
          .then((j) => {
            state.profileEmotes[name] = j || {};
          })
          .catch(() => {
            state.profileEmotes[name] = {};
          });
      }
      const pill = document.createElement("div");
      pill.className = "player-pill";
      if (name === currentPlayerProfile) {
        pill.classList.add("current");
      }
      const isYou = state.profile && name === state.profile;
      if (isYou) {
        pill.classList.add("you");
      }
      const status = state.playerStatuses[name] ? state.playerStatuses[name] : "";
      const label = name;
      // Show eliminated styling permanently once a player is out, EXCEPT during
      // the specific reveal where they were eliminated (so they appear normal while
      // their dice are still being shown alongside the other players').
      const justEliminated = state.showingRevealedDice &&
        state.justEliminatedNames && state.justEliminatedNames.has(name);
      const isPlayerEliminated =
        !justEliminated &&
        state.lastState &&
        state.lastState.started &&
        state.lastState.dice_counts &&
        state.lastState.dice_counts[name] === 0;
      if (isPlayerEliminated) {
        pill.classList.add("eliminated");
      }

      const profileImage = state.lastState && state.lastState.profile_images && state.lastState.profile_images[name];
      if (profileImage) {
        // create a wrapper so clouds can be positioned relative to the image only
        const wrap = document.createElement("div");
        wrap.className = "profile-img-wrap";
        wrap.style.position = "relative";
        wrap.style.display = "inline-block";

        const img = document.createElement("img");
        img.src = profileImage;
        img.className = "profile-img";
        img.alt = name;

        // Make the player's own profile image clickable to open emote cloud
        if (isYou) {
          wrap.style.cursor = "pointer";
          wrap.addEventListener("click", async (ev) => {
            ev.stopPropagation();
            // toggle existing cloud inside wrapper
            const existing = wrap.querySelector(".emote-cloud");
            if (existing) {
              existing.remove();
              return;
            }

            // Use prefetched emotes if available, otherwise wait for the fetch to complete
            let emotes = state.profileEmotes && state.profileEmotes[name];
            if (!emotes) {
              try {
                const res = await fetch(`/profile_emotes/${encodeURIComponent(name)}`);
                if (res.ok) emotes = await res.json();
              } catch (e) {
                emotes = {};
              }
              state.profileEmotes = state.profileEmotes || {};
              state.profileEmotes[name] = emotes || {};
            }

            // Create a radial cloud of up to 4 emote buttons around the profile image
            const cloud = document.createElement("div");
            cloud.className = "emote-cloud radial";

            const entries = Object.entries(emotes || {});
            const slots = ["pos-tl", "pos-tr", "pos-bl", "pos-br"];
            if (entries.length === 0) {
              const msg = document.createElement("div");
              msg.className = "emote-empty";
              msg.textContent = "No emotes";
              cloud.appendChild(msg);
            } else {
              entries.slice(0, 4).forEach(([key, meta], idx) => {
                const btn = document.createElement("button");
                btn.type = "button";
                btn.className = `emote-btn ${slots[idx]}`;
                // Tooltip should show the full content; visible button text should show the option key (or emoji/label when meta is object)
                btn.title = (typeof meta === 'string') ? meta : ((meta && meta.label) || key);

                const content = document.createElement("span");
                content.className = "emote-content";
                if (typeof meta === 'string') {
                  // show the option key to the picker (e.g. "Oops")
                  content.textContent = key;
                } else {
                  // if meta is an object, prefer emoji or label
                  content.textContent = (meta && meta.emoji) || (meta && meta.label) || key;
                }
                btn.appendChild(content);

                btn.addEventListener("click", (e) => {
                  e.stopPropagation();
                  socket.emit("send_emote", { emote: key });
                  cloud.remove();
                });

                cloud.appendChild(btn);
              });
            }

            wrap.appendChild(cloud);

            // Auto-hide the radial cloud after 6s
            setTimeout(() => {
              if (cloud && cloud.parentNode) cloud.remove();
            }, 6000);
          });
        }

        wrap.appendChild(img);
        pill.appendChild(wrap);
      }

      const labelSpan = document.createElement("span");
      labelSpan.className = "player-label";
      labelSpan.textContent = label;
      pill.appendChild(labelSpan);

      // Render status under the name (e.g., ready / not ready / disconnected / eliminated)
      const statusText = (status || "").toString().trim();
      let cleanStatus = "";
      if (isPlayerEliminated) {
        cleanStatus = "Eliminated";
      } else if (statusText) {
        // statusText may be like " (ready)" or "(disconnected)"; strip surrounding parens
        let s = statusText;
        if (s.startsWith("(" ) && s.endsWith(")")) {
          s = s.slice(1, -1).trim();
        }
        cleanStatus = s;
      }
      const statusEl = document.createElement("div");
      statusEl.className = "player-status";
      // Always put a character so the element has consistent line-height.
      // Use a non-breaking space as placeholder when there's no real status.
      statusEl.textContent = cleanStatus || "\u00A0";
      if (!cleanStatus) {
        statusEl.style.visibility = "hidden";
      }
      pill.appendChild(statusEl);

      const bidDiv = document.createElement("div");
      bidDiv.className = "player-last-bid";
      const lastBid = state.lastState && state.lastState.player_last_bids && state.lastState.player_last_bids[name];
      if (lastBid) {
        const bidLabelSpan = document.createElement("span");
        bidLabelSpan.className = "player-last-bid-label";
        bidLabelSpan.textContent = "Last bid:";

        const countSpan = document.createElement("span");
        countSpan.className = "player-last-bid-count";
        countSpan.textContent = `${lastBid.count} x`;

        const theme = (state.lastState && state.lastState.dice_themes && state.lastState.dice_themes[name]) || state.diceTheme;
        const valueImg = document.createElement("img");
        valueImg.className = "player-last-bid-dice";
        valueImg.alt = `${lastBid.value}`;
        valueImg.src = helpers.diceImageSrc(lastBid.value, theme);

        bidDiv.appendChild(bidLabelSpan);
        bidDiv.appendChild(countSpan);
        bidDiv.appendChild(valueImg);
      } else {
        bidDiv.classList.add("is-empty");
        bidDiv.innerHTML = "&nbsp;";
      }
      pill.appendChild(bidDiv);

      // Treat an empty array from allDice (eliminated player during reveal) the same as no dice
      const revealedDice = allDice[name] && allDice[name].length > 0 ? allDice[name] : null;
      const diceStr = revealedDice ? helpers.formatDice(revealedDice, lossMap[name], themeMap[name]) : "";
      const diceCount =
        !diceStr && state.lastState && state.lastState.dice_counts && state.lastState.dice_counts[name]
          ? state.lastState.dice_counts[name]
          : 0;
      // Always append a dice-row so the pill height stays consistent regardless of dice count
      const diceRow = document.createElement("div");
      diceRow.className = "dice-row";
      if (diceStr) {
        diceRow.innerHTML = diceStr;
      } else if (diceCount > 0) {
        const theme =
          (state.lastState && state.lastState.dice_themes && state.lastState.dice_themes[name]) ||
          state.diceTheme;
        for (let i = 0; i < diceCount; i++) {
          const img = document.createElement("img");
          img.className = "dice-img";
          img.alt = "?";
          img.src = `/static/assets/dice/${theme}/%3F.png`;
          diceRow.appendChild(img);
        }
      }
      pill.appendChild(diceRow);

      tableTop.appendChild(pill);
    });

    const yourDiceDisplay = document.getElementById("your_dice_display");
    const yourDiceLabel = document.getElementById("your_dice_label");
    const hasRolled = state.lastState && state.lastState.has_rolled;
    const hasDiceToShow =
      (state.lastState && state.lastState.your_dice && state.lastState.your_dice.length > 0) ||
      Object.keys(allDice).length > 0;

    if (state.profile && hasDiceToShow && (hasRolled || state.showingRevealedDice)) {
      const yourTheme =
        themeMap[state.profile] ||
        (state.lastState && state.lastState.dice_themes && state.lastState.dice_themes[state.profile]) ||
        state.diceTheme;
      
      let yourDice = allDice[state.profile] || state.lastState.your_dice || [];
      
      // Apply custom order if available and lengths match
      if (state.diceOrder.length === yourDice.length) {
        yourDice = state.diceOrder.map(idx => yourDice[idx]);
      } else {
        // Reset order if dice count changed
        state.diceOrder = yourDice.map((_, idx) => idx);
      }
      
      const diceMarkup = helpers.formatDice(yourDice, lossMap[state.profile] || 0, yourTheme, true);
      if (yourDiceDisplay) {
        yourDiceDisplay.innerHTML = diceMarkup;
        setupDiceDragAndDrop();
      }
      if (yourDiceLabel) {
        yourDiceLabel.style.display = "block";
      }
    } else {
      if (yourDiceDisplay) {
        yourDiceDisplay.innerHTML = "";
      }
      if (yourDiceLabel) {
        yourDiceLabel.style.display = "none";
      }
    }
  }

  function renderSpectators(spectators, profileImages) {
    const area = document.getElementById("spectator_area");
    if (!area) return;
    area.innerHTML = "";
    if (!spectators || spectators.length === 0) return;

    const label = document.createElement("div");
    label.className = "spectator-label";
    label.textContent = "Watching:";
    area.appendChild(label);

    const row = document.createElement("div");
    row.className = "spectator-row";
    spectators.forEach((name) => {
      const chip = document.createElement("div");
      chip.className = "spectator-chip";
      const imgSrc = profileImages[name];
      if (imgSrc) {
        const img = document.createElement("img");
        img.src = imgSrc;
        img.alt = name;
        img.className = "spectator-img";
        chip.appendChild(img);
      }
      const nameSpan = document.createElement("span");
      nameSpan.textContent = state.profile && name === state.profile ? "You" : name;
      chip.appendChild(nameSpan);
      row.appendChild(chip);
    });
    area.appendChild(row);
  }

  function makeBid() {
    if (state.isGameOver) {
      return;
    }
    if (!state.selectedBidCount || !state.selectedBidValue) {
      alert("Select a count and value first.");
      return;
    }
    socket.emit("make_bid", { count: state.selectedBidCount, value: state.selectedBidValue });
  }

  function callLiar() {
    if (state.isGameOver) {
      return;
    }
    socket.emit("call_liar");
  }

  function roll() {
    playSound("rolling_dice");
    socket.emit("roll");
  }

  socket.on("state", (data) => {
    renderState(data);
  });

  socket.on("turn_update", (data) => {
    helpers.updateTurnDisplay(data.current_turn);
    const logEl = document.getElementById("log");
    if (logEl && (logEl.textContent.includes("Game starts in") || logEl.textContent.includes("Countdown stopped"))) {
      logEl.textContent = "";
    }
  });

  socket.on("round_result", (data) => {
    if (data.game_over) {
      state.isGameOver = true;
      document.body.classList.add("game-over");
      updateActionBar({
        started: true,
        game_over: true,
        phase: state.lastState ? state.lastState.phase : "bidding",
        current_turn: state.lastState ? state.lastState.current_turn : null,
      });
    }
    const challengerText = helpers.you(data.challenger);
    const bidderText = helpers.you(data.bidder);
    const losses = data.losses || {};
    const isGatlingExact = data.actual === data.bid.count && state.lastState && state.lastState.gatling;
    const lossParts = isGatlingExact
      ? ["Everyone else loses 1 die"]
      : Object.entries(losses).map(([name, count]) => {
          const label = helpers.you(name);
          const lossText = count === 1 ? "1 die" : `${count} dice`;
          const loseVerb = label === "You" ? "lose" : "loses";
          return `${label} ${loseVerb} ${lossText}`;
        });
    const eliminatedNames = (data.eliminated || []).map(helpers.you);
    const eliminatedText = eliminatedNames.length
      ? `${eliminatedNames.join(", ")} ${eliminatedNames.length === 1 ? "is" : "are"} eliminated`
      : "";
    const diceSymbol = data.bid.value === 6 ? "★" : data.bid.value;
    const possessive = bidderText === "You" ? "your" : `${bidderText}'s`;
    const line1 = `${challengerText} called ${possessive} bluff`;
    const line2 = [`Bid ${data.bid.count} × ${diceSymbol} · actual ${data.actual}`, ...lossParts, eliminatedText].filter(Boolean).join(" · ");
    const logEl = document.getElementById("log");
    if (logEl) {
      logEl.textContent = line1 + "\n" + line2;
    }

    if (data.all_dice && state.lastState) {
      state.showingRevealedDice = true;
      state.justEliminatedNames = new Set(data.eliminated || []);
      state.revealedDice = { ...data.all_dice };
      state.revealedLosses = { ...(data.losses || {}) };
      const displayPlayers = state.lastState.all_players ? state.lastState.all_players : state.lastState.players;
      const themeMap = data.dice_themes || (state.lastState && state.lastState.dice_themes) || {};
      renderPlayers(displayPlayers, state.lastState.current_turn, data.all_dice, state.revealedLosses, themeMap);
      renderBiddingBoard(state.lastState);

      const yourDiceDisplay = document.getElementById("your_dice_display");
      if (state.profile && data.all_dice[state.profile] && yourDiceDisplay) {
        const highlightCount = state.revealedLosses[state.profile] || 0;
        const yourTheme = themeMap[state.profile] || state.diceTheme;
        yourDiceDisplay.innerHTML = helpers.formatDice(data.all_dice[state.profile], highlightCount, yourTheme);
      }
    }
  });

  // Display emotes sent by players as temporary bubbles
  socket.on("player_emote", (data) => {
    try {
      const from = data.from;
      const emoteKey = data.emote;
      const meta = data.meta || {};

      // Find the pill for that player
      const tableTop = document.getElementById("table_top");
      if (!tableTop) return;
      const pills = Array.from(tableTop.querySelectorAll(".player-pill"));
      const target = pills.find(p => {
        const label = p.querySelector(".player-label");
        if (!label) return false;
        const txt = label.textContent || "";
        // label is "You" for current user; check data-from against state.profile
        if (txt === "You") {
          return state.profile === from;
        }
        return txt === from;
      });

      if (!target) return;

      // create bubble
      const bubble = document.createElement("div");
      bubble.className = "emote-bubble";
      if (typeof meta === 'string') {
        bubble.textContent = meta;
      } else {
        bubble.textContent = (meta && meta.emoji) || (meta && meta.label) || emoteKey;
      }

      // place bubble near top of pill
      bubble.style.opacity = "0";
      target.appendChild(bubble);
      // trigger animation
      requestAnimationFrame(() => {
        bubble.style.opacity = "1";
        bubble.style.transform = "translateY(-8px)";
      });

      setTimeout(() => {
        if (bubble && bubble.parentNode) {
          bubble.style.opacity = "0";
          bubble.style.transform = "translateY(-18px)";
          setTimeout(() => bubble.remove(), 400);
        }
      }, 2200);
    } catch (e) {
      // ignore
    }
  });

  socket.on("game_over", (data) => {
    state.isGameOver = true;
    document.body.classList.add("game-over");
    const logEl = document.getElementById("log");
    if (logEl) {
      logEl.textContent = `Game over! Winner: ${data.winner}`;
    }
    updateActionBar({
      started: true,
      game_over: true,
      phase: state.lastState ? state.lastState.phase : "bidding",
      current_turn: state.lastState ? state.lastState.current_turn : null,
    });

    // Celebration video popup logic
    const celebrationModal = document.getElementById("celebration_modal");
    const celebrationTitle = document.getElementById("celebration_title");
    const celebrationProfileImage = document.getElementById("celebration_profile_image");
    const celebrationVideo = document.getElementById("celebration_video");
    const celebrationMessage = document.getElementById("celebration_message");
    const celebrationContinue = document.getElementById("celebration_continue");

    if (celebrationModal && celebrationTitle && celebrationProfileImage && celebrationVideo && celebrationMessage && celebrationContinue) {
      // Set winner info
      celebrationTitle.textContent = `Winner: ${data.winner}`;
      if (data.winner_profile_image) {
        celebrationProfileImage.src = data.winner_profile_image;
        celebrationProfileImage.style.display = "block";
      } else {
        celebrationProfileImage.style.display = "none";
      }
      celebrationMessage.textContent = data.celebration_message || "Well played.";

      // Set video source if provided
      if (data.celebration_video_url) {
        celebrationVideo.style.display = "block";
        try {
          const vidEl = document.getElementById("vol_video");
          celebrationVideo.volume = vidEl ? Number(vidEl.value) / 100 : 0.8;
        } catch (e) {
          // Ignore if setting volume is not allowed
        }

        // Create or show a loading overlay while the video buffers
        const loadingId = "celebration_video_loading";
        let loadingOverlay = document.getElementById(loadingId);
        if (!loadingOverlay) {
          loadingOverlay = document.createElement("div");
          loadingOverlay.id = loadingId;
          loadingOverlay.className = "celebration-video-loading";
          loadingOverlay.innerHTML = '<div class="spinner" aria-hidden="true"></div><div class="loading-text">Loading video...</div>';
          celebrationVideo.parentNode.style.position = "relative";
          celebrationVideo.parentNode.appendChild(loadingOverlay);
        }
        loadingOverlay.style.display = "flex";

        // Set source and preload
        celebrationVideo.preload = "auto";
        celebrationVideo.src = data.celebration_video_url;
        celebrationVideo.load();

        // Handlers
        const onCanPlay = () => {
          if (loadingOverlay) loadingOverlay.style.display = "none";
          celebrationVideo.play().catch(() => {});
          cleanup();
        };
        const onError = () => {
          if (loadingOverlay) loadingOverlay.style.display = "none";
          cleanup();
        };
        const onWaiting = () => {
          if (loadingOverlay) loadingOverlay.style.display = "flex";
        };
        function cleanup() {
          celebrationVideo.removeEventListener("canplaythrough", onCanPlay);
          celebrationVideo.removeEventListener("error", onError);
          celebrationVideo.removeEventListener("waiting", onWaiting);
        }

        celebrationVideo.addEventListener("canplaythrough", onCanPlay);
        celebrationVideo.addEventListener("error", onError);
        celebrationVideo.addEventListener("waiting", onWaiting);
      } else {
        celebrationVideo.style.display = "none";
      }

      celebrationContinue.style.display = "inline-block";
      celebrationModal.style.display = "flex";
      document.body.classList.add("modal-open");

      // Continue button always visible and clickable
      celebrationContinue.onclick = () => {
        // Stop video playback if playing
        if (celebrationVideo && !celebrationVideo.paused) {
          celebrationVideo.pause();
          celebrationVideo.currentTime = 0;
        }
        celebrationModal.style.display = "none";
        document.body.classList.remove("modal-open");
        // Emit rematch_accept to backend
        socket.emit("rematch_accept");
        // Pause the video
        if (celebrationVideo && !celebrationVideo.paused) {
          celebrationVideo.pause();
          celebrationVideo.currentTime = 0;
        }
        // Show waiting message in modal
        celebrationMessage.textContent = "Waiting for other players to continue...";
        celebrationMessage.style.fontSize = "18px";
        celebrationMessage.style.color = "#2563eb";
        celebrationMessage.style.fontWeight = "bold";
        celebrationContinue.style.display = "none";


        // Show waiting message; we intentionally do not render vote boxes here
        // (the UI will simply display the "Waiting for other players to continue..." message)

        // Keep modal open and visible
        celebrationModal.style.display = "flex";
        document.body.classList.add("modal-open");
      };
    } else {
      // Fallback to rematch modal if celebration modal not found
      if (rematchModal) {
        rematchModal.style.display = "flex";
      }
      document.body.classList.add("modal-open");
      if (rematchYesButton) {
        rematchYesButton.disabled = false;
        rematchYesButton.textContent = "Yes";
      }
    }
  });

  socket.on("rematch_reset", (data) => {
        // Update board to ready/not ready state
        if (data.state && typeof game.renderState === "function") {
          game.renderState(data.state);
        }
    state.isGameOver = false;
    document.body.classList.remove("game-over");
    state.showingRevealedDice = false;
    state.revealedDice = {};
    state.revealedLosses = {};

    // Reset local rematch vote tracker
    window._localRematchVotes = 0;

    if (rematchYesButton) {
      rematchYesButton.disabled = false;
      rematchYesButton.textContent = "Yes";
    }

    if (rematchModal) {
      rematchModal.style.display = "none";
    }
    // Hide celebration modal and waiting boxes
    const celebrationModal = document.getElementById("celebration_modal");
    if (celebrationModal) {
      celebrationModal.style.display = "none";
    }
    document.body.classList.remove("modal-open");
    const oldBoxes = document.getElementById("waiting_boxes_row");
    if (oldBoxes) oldBoxes.remove();

    // Show ready/not ready state
    const gameUi = document.getElementById("game_ui");
    if (gameUi) gameUi.style.display = "block";
    const profileSelection = document.getElementById("profile_selection");
    if (profileSelection) profileSelection.style.display = "none";
    document.body.classList.add("in-game");
    const actionReady = document.getElementById("action_ready");
    if (actionReady) {
      actionReady.textContent = "Ready";
      actionReady.onclick = window.ready;
    }

    const gameInfoEl = document.getElementById("game_info");
    if (gameInfoEl) gameInfoEl.style.display = "none";

    const selectedMode = document.getElementById("selected_mode");
    if (selectedMode) {
      selectedMode.textContent = data.bidding_mode || "None";
    }
    const selectedGatling = document.getElementById("selected_gatling");
    if (selectedGatling) {
      selectedGatling.textContent = data.gatling ? "On" : "Off";
    }

    const logEl = document.getElementById("log");
    if (logEl) {
      logEl.textContent = "";
    }
    const countdownEl = document.getElementById("countdown");
    if (countdownEl) {
      countdownEl.textContent = "";
    }

    if (data.players) {
      state.playerStatuses = {};
      data.players.forEach((p) => {
        state.playerStatuses[p.name] = p.status || "";
      });
    }

    updateActionBar({ started: false });
  });

  game.renderState = renderState;
  game.renderBiddingBoard = renderBiddingBoard;
  game.renderPlayers = renderPlayers;
  game.updateActionBar = updateActionBar;

  window.makeBid = makeBid;
  window.callLiar = callLiar;
  window.roll = roll;
})();
