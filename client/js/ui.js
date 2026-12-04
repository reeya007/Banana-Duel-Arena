// Shared game helpers used on every screen: HUD player badge, sound effects,
// keyboard shortcuts, the controls (help) dialog, pop-up dialogs, the 0-9 keypad and toasts.
// Everything is inside one UI object so page scripts can use UI.something().
// Code drafted with help from Claude (Anthropic AI).
const UI = (() => {
  /* ---------- Small DOM helper (textContent only, never innerHTML) ---------- */
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  /* ---------- Sound effects made with the Web Audio API (no sound files needed) ---------- */
  const SOUNDS = {
    click: [[660, 0.05]],
    tick: [[990, 0.04]],
    correct: [[660, 0.08], [880, 0.08], [1320, 0.16]],
    wrong: [[220, 0.12], [150, 0.22]],
    start: [[440, 0.09], [660, 0.09], [880, 0.18]],
    win: [[523, 0.12], [659, 0.12], [784, 0.12], [1047, 0.32]],
    lose: [[392, 0.16], [330, 0.16], [262, 0.34]],
  };
  let audioCtx = null;
  let muted = false;
  try { muted = localStorage.getItem('bda-muted') === '1'; } catch (e) { /* storage blocked */ }

  function play(name) {
    if (muted || !SOUNDS[name]) return;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      let t = audioCtx.currentTime;
      SOUNDS[name].forEach(([freq, dur]) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'square';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.05, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
        osc.connect(gain).connect(audioCtx.destination);
        osc.start(t);
        osc.stop(t + dur);
        t += dur;
      });
    } catch (e) { /* sound is optional */ }
  }

  function showSoundState() {
    const btn = document.getElementById('sound-btn');
    if (!btn) return;
    btn.textContent = muted ? '🔇' : '🔊';
    btn.setAttribute('aria-pressed', String(!muted));
  }

  function toggleSound() {
    muted = !muted;
    try { localStorage.setItem('bda-muted', muted ? '1' : '0'); } catch (e) { /* storage blocked */ }
    showSoundState();
    toast(muted ? 'Sound off' : 'Sound on');
  }

  /* ---------- Toast messages ---------- */
  function toast(text, type) {
    let wrap = document.querySelector('.toast-wrap');
    if (!wrap) {
      wrap = el('div', 'toast-wrap');
      wrap.setAttribute('role', 'status');
      document.body.appendChild(wrap);
    }
    const t = el('div', 'toast ' + (type || ''), text);
    wrap.appendChild(t);
    setTimeout(() => t.remove(), 2400);
  }

  /* ---------- Keyboard shortcuts ---------- */
  // Each shortcut: { keys: ['n', ' '], label: 'New puzzle', display: 'N / Space', run(event) }
  // run() can return false to say "not right now", then the key is left alone.
  const pageKeys = [];
  const globalKeys = [];
  let activeModal = null;
  let backHandler = () => {
    const target = document.body.dataset.back;
    if (target) window.location.href = target;
  };

  const KEY_NAMES = { escape: 'Esc', enter: 'Enter', ' ': 'Space', arrowup: '↑', arrowdown: '↓', arrowleft: '←', arrowright: '→' };
  const prettyKey = (k) => KEY_NAMES[k.toLowerCase()] || k.toUpperCase();

  function onKey(keys, label, run, display) {
    pageKeys.push({ keys: keys.map((k) => k.toLowerCase()), label, run, display: display || keys.map(prettyKey).join(' / ') });
  }

  function setBackHandler(fn) { backHandler = fn; }

  function isTyping(target) {
    return target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
  }

  // One keydown listener for the whole page
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return; // leave browser shortcuts alone
    const key = e.key.toLowerCase();

    // 1. An open dialog gets the keys first
    if (activeModal) { activeModal.handleKey(e, key); return; }

    // 2. While typing in a text box only Esc is a shortcut
    if (isTyping(e.target) && key !== 'escape') return;

    // 3. Esc always means "go back"
    if (key === 'escape') { e.preventDefault(); backHandler(); return; }

    // 4. Screen shortcuts first, then the global ones
    for (const s of [...pageKeys, ...globalKeys]) {
      if (s.keys.includes(key) && s.run(e) !== false) { e.preventDefault(); return; }
    }
  });

  /* ---------- Pop-up dialog ---------- */
  // buttons: [{ label, keys: ['enter'], primary: true, run() }]
  function openModal({ title, titleClass, text, body, buttons, onClose }) {
    closeModal();
    const overlay = el('div', 'overlay');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'modal-title');
    const card = el('div', 'panel overlay-card');
    const h = el('h2', 'overlay-title ' + (titleClass || ''), title);
    h.id = 'modal-title';
    card.appendChild(h);
    if (text) card.appendChild(el('p', 'overlay-text', text));
    if (body) card.appendChild(body);

    const actions = el('div', 'overlay-actions');
    const bound = [];
    (buttons || []).forEach((b) => {
      const btn = el('button', 'btn' + (b.primary ? '' : ' btn-ghost'));
      btn.type = 'button';
      btn.append(b.label);
      if (b.keys && b.keys.length) btn.appendChild(el('kbd', '', prettyKey(b.keys[0])));
      const run = () => { closeModal(); if (b.run) b.run(); };
      btn.addEventListener('click', run);
      actions.appendChild(btn);
      bound.push({ keys: (b.keys || []).map((k) => k.toLowerCase()), run });
    });
    card.appendChild(actions);
    overlay.appendChild(card);
    document.body.appendChild(overlay);

    activeModal = {
      handleKey(e, key) {
        const hit = bound.find((b) => b.keys.includes(key));
        if (hit) { e.preventDefault(); hit.run(); return; }
        if (key === 'escape') { e.preventDefault(); closeModal(); if (onClose) onClose(); }
      },
    };
    const first = actions.querySelector('.btn');
    if (first) first.focus();
  }

  function closeModal() {
    const open = document.querySelector('.overlay[role="dialog"]');
    if (open) open.remove();
    activeModal = null;
  }

  function isModalOpen() { return activeModal !== null; }

  /* ---------- Controls dialog (press ? or H) ---------- */
  function showHelp() {
    const list = el('ul', 'help-list');
    const rows = [...pageKeys, ...globalKeys];
    if (document.body.dataset.back) rows.unshift({ display: 'Esc', label: document.body.dataset.backLabel || 'Back to menu' });
    rows.forEach((s) => {
      const li = el('li');
      li.append(el('span', '', s.label), el('kbd', '', s.display));
      list.appendChild(li);
    });
    openModal({ title: 'Controls', body: list, buttons: [{ label: 'Got it', keys: ['enter'], primary: true }] });
  }

  // '/' as well, because some keyboards report Shift+/ as '/' instead of '?'
  globalKeys.push({ keys: ['?', '/', 'h'], label: 'Show controls', display: '? / H', run: showHelp });
  globalKeys.push({ keys: ['m'], label: 'Sound on / off', display: 'M', run: toggleSound });

  /* ---------- On-screen keypad 0-9 (works with mouse, touch and keyboard) ---------- */
  function createKeypad(container, onDigit) {
    const buttons = {};
    let enabled = false;

    function press(digit) {
      if (!enabled) return;
      play('click');
      onDigit(digit);
    }

    ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'].forEach((d) => {
      const b = el('button', 'key', d);
      b.type = 'button';
      b.setAttribute('aria-label', 'Answer ' + d);
      b.addEventListener('mousedown', (e) => e.preventDefault()); // do not steal keyboard focus
      b.addEventListener('click', () => press(d));
      container.appendChild(b);
      buttons[d] = b;
    });

    // keydown presses the key down, keyup lets it back up (just like a real keyboard)
    onKey(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'], 'Answer with a digit', (e) => {
      if (e.repeat || !enabled) return; // holding a key down does not spam answers
      buttons[e.key].classList.add('pressed');
      press(e.key);
    }, '0 – 9');
    document.addEventListener('keyup', (e) => {
      if (buttons[e.key]) buttons[e.key].classList.remove('pressed');
    });
    window.addEventListener('blur', () => Object.values(buttons).forEach((b) => b.classList.remove('pressed')));

    return {
      setEnabled(on) {
        enabled = on;
        Object.values(buttons).forEach((b) => { b.disabled = !on; });
      },
      // Briefly colour one key, e.g. mark('7', 'wrong')
      mark(digit, cls) {
        const b = buttons[String(digit)];
        if (!b) return;
        b.classList.remove('correct', 'wrong');
        void b.offsetWidth; // restart the CSS animation
        b.classList.add(cls);
        setTimeout(() => b.classList.remove(cls), 900);
      },
    };
  }

  /* ---------- Logged-in player (HUD badge) ---------- */
  let mePromise = null;
  function getMe(refresh) {
    if (!mePromise || refresh) {
      mePromise = fetch('/api/auth/me')
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
    }
    return mePromise;
  }

  async function fillHud(refresh) {
    if (!document.getElementById('player-badge')) return;
    const me = await getMe(refresh);
    document.getElementById('hud-name').textContent = me ? me.username : 'Guest';
    document.getElementById('hud-rating').textContent = me ? `★ ${me.rating}` : 'Not logged in';
    document.getElementById('hud-avatar').textContent = me ? me.username[0].toUpperCase() : '?';
  }

  function goLogin() { window.location.href = '/index.html'; }

  async function logout() {
    try { await fetch('/api/auth/logout', { method: 'POST' }); } catch (e) { /* go to login anyway */ }
    goLogin();
  }

  /* ---------- Floating bananas in the background ---------- */
  function decorate() {
    const deco = el('div', 'bg-deco');
    deco.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 10; i++) {
      const s = el('span', '', '🍌');
      s.style.left = Math.random() * 100 + '%';
      s.style.fontSize = 18 + Math.random() * 30 + 'px';
      s.style.animationDuration = 16 + Math.random() * 18 + 's';
      s.style.animationDelay = -Math.random() * 34 + 's';
      deco.appendChild(s);
    }
    document.body.prepend(deco);
  }

  /* ---------- Start-up ---------- */
  decorate();
  showSoundState();
  fillHud();
  const bind = (id, fn) => { const b = document.getElementById(id); if (b) b.addEventListener('click', fn); };
  bind('back-btn', () => backHandler());
  bind('help-btn', showHelp);
  bind('sound-btn', toggleSound);
  bind('logout-btn', logout);

  return { el, play, toast, onKey, setBackHandler, openModal, closeModal, isModalOpen, createKeypad, getMe, fillHud, goLogin, logout };
})();
