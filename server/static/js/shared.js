(function () {
  // Fluid scaling: keep --s on <html> so all calc(Xpx * var(--s)) values shrink proportionally.
  // Natural design width is 820px; below that the whole UI scales down linearly.
  function _applyScale() {
    var s = Math.min(1, document.documentElement.clientWidth / 820);
    document.documentElement.style.setProperty('--s', s.toFixed(4));
  }
  _applyScale();
  window.addEventListener('resize', _applyScale);

  const App = (window.App = {
    socket: io(),
    state: {
      profile: null,
      playerToken: null,
      lastState: null,
      playerStatuses: {},
      selectedBidCount: null,
      selectedBidValue: null,
      selectedBidIsStar: false,
      activePickerKey: null,
      hasLocalSelection: false,
      showingRevealedDice: false,
      revealedDice: {},
      revealedLosses: {},
      diceTheme: localStorage.getItem("diceTheme") || "default",
      isGameOver: false,
      diceOrder: [], // Custom order for player's own dice
    },
    helpers: {},
    game: {},
  });

  function initializePlayerToken() {
    App.state.playerToken = localStorage.getItem("playerToken");
    if (!App.state.playerToken) {
      App.state.playerToken =
        "player_" + Date.now() + "_" + Math.random().toString(36).substr(2, 9);
      localStorage.setItem("playerToken", App.state.playerToken);
    }
  }

  initializePlayerToken();

  App.helpers.you = function you(name) {
    return name === App.state.profile ? "You" : name;
  };

  App.helpers.diceImageSrc = function diceImageSrc(value, themeOverride) {
    const theme = themeOverride || App.state.diceTheme || "default";
    const filename = value === 6 ? "star" : value;
    return `/static/assets/dice/${theme}/${filename}.png`;
  };

  App.helpers.formatDice = function formatDice(dice, highlightCount = 0, themeOverride, enableDrag = false) {
    if (!dice || dice.length === 0) return "-";
    const total = dice.length;
    const highlightFrom = Math.max(0, total - (highlightCount || 0));
    return dice
      .map((value, index) => {
        const highlightClass = index >= highlightFrom ? " loss-highlight" : "";
        const dragAttrs = enableDrag ? `draggable="true" data-dice-index="${index}"` : "";
        return `<img class="dice-img${highlightClass}" ${dragAttrs} src="${App.helpers.diceImageSrc(
          value,
          themeOverride
        )}" alt="${value}" style="${enableDrag ? 'cursor: move;' : ''}" />`;
      })
      .join("");
  };

  App.helpers.buildBiddingSequence = function buildBiddingSequence(useWild, maxDice) {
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

    if (sequence.length > 0 && sequence[sequence.length - 1].isStar) {
      sequence.pop();
    }

    return sequence;
  };

  App.helpers.updateTurnDisplay = function updateTurnDisplay(currentPlayerProfile) {
    let turnText;
    if (currentPlayerProfile && App.state.profile && currentPlayerProfile === App.state.profile) {
      turnText = "Your turn";
    } else if (currentPlayerProfile) {
      turnText = currentPlayerProfile + "'s turn";
    } else {
      turnText = "Waiting...";
    }
    const turnEl = document.getElementById("turn");
    if (turnEl) {
      turnEl.textContent = turnText;
    }
  };

  App.socket.on("error", (data) => {
    alert(data.msg);
  });
})();
