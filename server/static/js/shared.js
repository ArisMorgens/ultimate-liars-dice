(function () {
  // Fluid scaling: keep --s on <html> so all calc(Xpx * var(--s)) values shrink proportionally.
  // Scale down if either the viewport is narrower than 820px or shorter than the content's natural height.
  function _applyScale() {
    var el = document.documentElement;
    el.style.setProperty('--s', '1');
    var naturalHeight = document.body.scrollHeight;
    var s = Math.min(1, el.clientWidth / 820, el.clientHeight / naturalHeight);
    el.style.setProperty('--s', s.toFixed(4));
  }
  _applyScale();
  window.addEventListener('resize', _applyScale);

  // Re-scale after any DOM change (e.g. bidding board appearing/disappearing), debounced via rAF.
  var _scalePending = false;
  new MutationObserver(function () {
    if (!_scalePending) {
      _scalePending = true;
      requestAnimationFrame(function () {
        _scalePending = false;
        _applyScale();
      });
    }
  }).observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });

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
      soundVolume: parseFloat(localStorage.getItem('soundVolume') || '0.8'),
      videoVolume: parseFloat(localStorage.getItem('videoVolume') || '0.8'),
    },
    helpers: {},
    game: {},
  });

  function initializePlayerToken() {
    App.state.playerToken = localStorage.getItem("playerToken");
    if (!App.state.playerToken) {
      App.state.playerToken =
        "player_" + Date.now() + "_" + Math.random().toString(36).substring(2, 11);
      localStorage.setItem("playerToken", App.state.playerToken);
    }
  }

  initializePlayerToken();

  // Wire up volume control widget
  (function () {
    var widget   = document.getElementById('vol_widget');
    var toggle   = document.getElementById('vol_toggle');
    var sfxSlider   = document.getElementById('vol_sfx');
    var videoSlider = document.getElementById('vol_video');
    if (!widget || !toggle || !sfxSlider || !videoSlider) return;

    sfxSlider.value   = Math.round(App.state.soundVolume * 100);
    videoSlider.value = Math.round(App.state.videoVolume * 100);

    // Track whether the last mousedown started inside the widget, so dragging a
    // slider handle outside the widget boundary doesn't accidentally close the panel.
    var _dragStartedInside = false;
    widget.addEventListener('mousedown', function () { _dragStartedInside = true; });
    document.addEventListener('mouseup',  function () { _dragStartedInside = false; });

    toggle.addEventListener('click', function (e) {
      e.stopPropagation();
      var isOpen = widget.classList.toggle('open');
      toggle.setAttribute('aria-expanded', String(isOpen));
    });

    document.addEventListener('click', function (e) {
      if (_dragStartedInside || widget.contains(e.target)) return;
      widget.classList.remove('open');
      toggle.setAttribute('aria-expanded', 'false');
    });

    sfxSlider.addEventListener('input', function () {
      App.state.soundVolume = Number(sfxSlider.value) / 100;
      localStorage.setItem('soundVolume', App.state.soundVolume);
    });

    videoSlider.addEventListener('input', function () {
      App.state.videoVolume = Number(videoSlider.value) / 100;
      localStorage.setItem('videoVolume', App.state.videoVolume);
      // Apply immediately if a celebration video is already playing
      var video = document.getElementById('celebration_video');
      if (video) video.volume = App.state.videoVolume;
    });
  })();

  App.helpers.escapeHtml = function escapeHtml(str) {
    return String(str).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  };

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

  App.helpers.buildBiddingSequence = function buildBiddingSequence(maxDice) {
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
    const logEl = document.getElementById("log");
    if (logEl) {
      logEl.textContent = data.msg;
      setTimeout(() => { if (logEl.textContent === data.msg) logEl.textContent = ""; }, 3000);
    }
  });

  (function () {
    var overlay = document.getElementById("disconnect_overlay");
    var knownServerId = null;

    App.socket.on("connection_ack", function (data) {
      if (knownServerId === null) {
        knownServerId = data.server_id;
      } else if (data.server_id !== knownServerId) {
        window.location.reload();
      }
    });

    App.socket.on("disconnect", function () {
      if (overlay) overlay.classList.add("visible");
    });

    App.socket.on("connect", function () {
      if (overlay) overlay.classList.remove("visible");
    });
  })();

  // Rules modal
  (function () {
    var btn     = document.getElementById('rules_btn');
    var modal   = document.getElementById('rules_modal');
    var closeBtn = document.getElementById('rules_close');
    var content = document.getElementById('rules_content');
    if (!btn || !modal || !closeBtn || !content) return;

    var rulesCache = null;

    function mdInline(text) {
      return text
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        .replace(/\*(.+?)\*/g, '<em>$1</em>')
        .replace(/`([^`]+)`/g, '<code>$1</code>');
    }

    function renderMarkdown(md) {
      var lines = md.split('\n');
      var out = [];
      var inList = false;
      var inPre = false;
      var preLines = [];

      for (var i = 0; i < lines.length; i++) {
        var line = lines[i];

        if (line.startsWith('```')) {
          if (!inPre) { inPre = true; preLines = []; continue; }
          else { inPre = false; out.push('<pre>' + preLines.join('\n') + '</pre>'); continue; }
        }
        if (inPre) { preLines.push(line); continue; }

        if (line.startsWith('# ')) {
          if (inList) { out.push('</ul>'); inList = false; }
          out.push('<h1>' + mdInline(line.slice(2)) + '</h1>');
        } else if (line.startsWith('## ')) {
          if (inList) { out.push('</ul>'); inList = false; }
          out.push('<h2>' + mdInline(line.slice(3)) + '</h2>');
        } else if (line.startsWith('### ')) {
          if (inList) { out.push('</ul>'); inList = false; }
          out.push('<h3>' + mdInline(line.slice(4)) + '</h3>');
        } else if (/^- /.test(line)) {
          if (!inList) { out.push('<ul>'); inList = true; }
          out.push('<li>' + mdInline(line.slice(2)) + '</li>');
        } else if (line.trim() === '') {
          if (inList) { out.push('</ul>'); inList = false; }
        } else {
          if (inList) { out.push('</ul>'); inList = false; }
          out.push('<p>' + mdInline(line) + '</p>');
        }
      }
      if (inList) out.push('</ul>');
      return out.join('');
    }

    function openModal() {
      modal.classList.add('open');
      modal.setAttribute('aria-hidden', 'false');
      if (rulesCache !== null) return;
      fetch(window.RULES_URL || '/docs/rules.md')
        .then(function (r) { return r.text(); })
        .then(function (md) {
          rulesCache = md;
          content.innerHTML = renderMarkdown(md);
        })
        .catch(function () {
          content.textContent = 'Could not load rules.';
        });
    }

    function closeModal() {
      modal.classList.remove('open');
      modal.setAttribute('aria-hidden', 'true');
    }

    btn.addEventListener('click', openModal);
    closeBtn.addEventListener('click', closeModal);
    modal.addEventListener('click', function (e) {
      if (e.target === modal) closeModal();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && modal.classList.contains('open')) closeModal();
    });
  })();

  // Preload dice images for the current theme so they're cached before the first roll.
  (function () {
    const theme = localStorage.getItem("diceTheme") || "default";
    ["1", "2", "3", "4", "5", "star", "?"].forEach(function (v) {
      new Image().src = `/static/assets/dice/${theme}/${v}.png`;
    });
  })();
})();
