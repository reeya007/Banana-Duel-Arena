// Duel screen. Four kinds of events drive it:
//  - user events: clicks, the on-screen keypad and keyboard shortcuts (0-9, Enter, Esc)
//  - server events from Socket.IO (match:found, round:start, round:end, match:end ...)
//  - timer events (round clock, lockout, VS countdown)
//  - network events (connect_error, disconnect)
// Code drafted with help from Claude (Anthropic AI).
const $ = (id) => document.getElementById(id);
const socket = io();

const ROUNDS = 5;
const WINS_NEEDED = 3;
const ROUND_MS = 60000;

// lobby -> searching -> starting -> playing <-> between -> over
let state = 'lobby';
let myName = null;
let opponentName = null;
let roundActive = false;
let lastDigit = null;
let leaving = false;
let clockTimer = null;
let lockTimer = null;
let vsTimer = null;
let bannerTimer = null;
let reconnectTimer = null;

UI.getMe().then((me) => { if (me) myName = me.username; });
const keypad = UI.createKeypad($('keypad'), submitAnswer);
keypad.setEnabled(false);

/* ---------- Helpers ---------- */
const inMatch = () => ['starting', 'playing', 'between'].includes(state);

function showSection(name) {
  ['lobby', 'searching', 'arena'].forEach((id) => { $(id).hidden = id !== name; });
}

function setStatus(text, isError) {
  $('status').textContent = text;
  $('status').classList.toggle('error', Boolean(isError));
}

function setFeed(text, cls) {
  $('feed').textContent = text;
  $('feed').className = 'feed' + (cls ? ' ' + cls : '');
}

function setPips(container, score) {
  if (!container.children.length) {
    for (let i = 0; i < WINS_NEEDED; i++) container.appendChild(UI.el('span', 'pip'));
  }
  [...container.children].forEach((pip, i) => pip.classList.toggle('on', i < score));
}

// The server sends [{ username, score }, ...]. Work out which entry is me.
function renderScores(scores) {
  const opp = scores.find((s) => s.username === opponentName) || scores[1];
  const me = scores.find((s) => s !== opp) || scores[0];
  $('me-name').textContent = me.username;
  $('opp-name').textContent = opp.username;
  $('me-avatar').textContent = me.username[0].toUpperCase();
  $('opp-avatar').textContent = opp.username[0].toUpperCase();
  setPips($('me-pips'), me.score);
  setPips($('opp-pips'), opp.score);
  return { me, opp };
}

function flashStage(kind) {
  const stage = $('stage');
  stage.classList.remove('flash-correct', 'flash-wrong');
  void stage.offsetWidth;
  stage.classList.add('flash-' + kind);
  setTimeout(() => stage.classList.remove('flash-' + kind), 700);
}

function showBanner(title, sub, variant, ms) {
  clearTimeout(bannerTimer);
  const banner = $('round-banner');
  const inner = $('round-banner-inner');
  inner.replaceChildren(title);
  if (sub) inner.appendChild(UI.el('small', '', sub));
  banner.className = 'round-banner ' + (variant || '');
  banner.hidden = false;
  inner.style.animation = 'none';
  void inner.offsetWidth;
  inner.style.animation = '';
  bannerTimer = setTimeout(() => { banner.hidden = true; }, ms || 2600);
}

function hideBanner() {
  clearTimeout(bannerTimer);
  $('round-banner').hidden = true;
}

/* ---------- Timer events ---------- */
function startClock(durationMs) {
  clearInterval(clockTimer);
  const endsAt = Date.now() + durationMs; // local clock, so it works even if the two clocks differ
  let lastSecond = null;
  const tick = () => {
    const leftMs = Math.max(0, endsAt - Date.now());
    const left = Math.ceil(leftMs / 1000);
    const danger = left <= 10;
    $('clock').textContent = left;
    $('timebar-fill').style.width = (leftMs / ROUND_MS) * 100 + '%';
    $('clock').classList.toggle('danger', danger);
    $('timebar-fill').classList.toggle('danger', danger);
    if (left !== lastSecond && left > 0 && left <= 5) UI.play('tick');
    lastSecond = left;
    if (leftMs <= 0) clearInterval(clockTimer);
  };
  tick();
  clockTimer = setInterval(tick, 200);
}

function stopClock() {
  clearInterval(clockTimer);
  $('clock').classList.remove('danger');
  $('timebar-fill').classList.remove('danger');
}

function startLockout(ms) {
  clearTimeout(lockTimer);
  keypad.setEnabled(false);
  $('lockout').hidden = false;
  const fill = $('lockout-fill');
  fill.style.transition = 'none';
  fill.style.transform = 'scaleX(1)';
  void fill.offsetWidth;
  fill.style.transition = `transform ${ms}ms linear`;
  fill.style.transform = 'scaleX(0)';
  lockTimer = setTimeout(endLockout, ms);
}

function endLockout() {
  clearTimeout(lockTimer);
  $('lockout').hidden = true;
  if (roundActive) { // only unlock if the round is still running
    keypad.setEnabled(true);
    setFeed('Unlocked! Try again.', '');
  }
}

function showVsSplash(opponent) {
  $('vs-me').textContent = myName || 'You';
  $('vs-opp').textContent = opponent;
  $('vs-sub').textContent = 'Get ready!';
  $('vs-splash').hidden = false;
  UI.play('start');
  let n = 3;
  const show = (value) => {
    const count = $('vs-count');
    count.textContent = value;
    count.classList.remove('pop');
    void count.offsetWidth;
    count.classList.add('pop');
  };
  show(n);
  clearInterval(vsTimer);
  vsTimer = setInterval(() => {
    n--;
    if (n > 0) { show(n); UI.play('tick'); return; }
    clearInterval(vsTimer);
    show('🍌');
    $('vs-sub').textContent = 'Loading the puzzle…';
  }, 1000);
}

function hideVsSplash() {
  clearInterval(vsTimer);
  $('vs-splash').hidden = true;
}

function resetArena() {
  roundActive = false;
  stopClock();
  clearTimeout(lockTimer);
  clearInterval(reconnectTimer);
  $('lockout').hidden = true;
  keypad.setEnabled(false);
  hideBanner();
  $('puzzle').removeAttribute('src');
  $('stage-msg').textContent = '';
  $('loader').hidden = true;
  $('clock').textContent = '60';
  $('timebar-fill').style.width = '100%';
  $('me-pips').replaceChildren();
  $('opp-pips').replaceChildren();
  setFeed('');
}

/* ---------- User actions ---------- */
function findMatch() {
  if (state !== 'lobby' && state !== 'over') return false;
  UI.closeModal();
  state = 'searching';
  setStatus('');
  showSection('searching');
  UI.play('click');
  socket.emit('queue:join');
}

function cancelSearch() {
  if (state !== 'searching') return;
  socket.emit('queue:leave');
  backToLobby();
  UI.toast('Search cancelled');
}

function backToLobby() {
  state = 'lobby';
  resetArena();
  hideVsSplash();
  showSection('lobby');
  $('find-btn').focus();
}

function submitAnswer(digit) {
  if (!roundActive) return;
  lastDigit = digit;
  socket.emit('answer:submit', { answer: digit });
}

function confirmLeave() {
  UI.openModal({
    title: 'Leave match?',
    text: 'If you do not come back within 15 seconds you lose the match and rating points.',
    buttons: [
      { label: 'Stay', keys: ['n'], primary: true },
      { label: 'Leave', keys: ['y'], run: () => { leaving = true; window.location.href = 'home.html'; } },
    ],
  });
}

// Esc does different things depending on where you are
UI.setBackHandler(() => {
  if (state === 'searching') return cancelSearch();
  if (inMatch()) return confirmLeave();
  window.location.href = 'home.html';
});

$('find-btn').addEventListener('click', findMatch);
$('cancel-btn').addEventListener('click', cancelSearch);
UI.onKey(['Enter', ' '], 'Find a match', () => findMatch(), 'Enter / Space');

// Browser warning if the tab is closed in the middle of a match
window.addEventListener('beforeunload', (e) => {
  if (inMatch() && !leaving) { e.preventDefault(); e.returnValue = ''; }
});

$('puzzle').addEventListener('load', () => { $('loader').hidden = true; });

/* ---------- Network events ---------- */
socket.on('connect_error', (err) => {
  if (err.message === 'Not logged in') { UI.goLogin(); return; }
  setStatus('Cannot connect to the game server. Retrying…', true);
});

socket.on('disconnect', () => {
  if (inMatch()) setFeed('Connection lost. Reconnecting…', 'warn');
});

/* ---------- Server events ---------- */
socket.on('queue:waiting', () => { state = 'searching'; showSection('searching'); });

socket.on('error:msg', ({ message }) => {
  UI.play('wrong');
  if (state === 'searching') backToLobby();
  setStatus(message, true);
});

socket.on('match:found', ({ opponent }) => {
  opponentName = opponent;
  state = 'starting';
  resetArena();
  showSection('arena');
  renderScores([{ username: myName || 'You', score: 0 }, { username: opponent, score: 0 }]);
  setFeed('Match found! First to 3 round wins takes it.');
  showVsSplash(opponent);
});

socket.on('round:start', ({ round, image, durationMs, scores }) => {
  hideVsSplash();
  state = 'playing';
  roundActive = true;
  $('round-label').textContent = `Round ${round}/${ROUNDS}`;
  $('stage-msg').textContent = '';
  $('loader').hidden = false;
  $('puzzle').src = image;
  renderScores(scores);
  startClock(durationMs);
  clearTimeout(lockTimer);
  $('lockout').hidden = true;
  keypad.setEnabled(true);
  setFeed('Press a number key (0–9) to answer!');
  showBanner(`Round ${round}`, 'Go!', 'neutral', 1000);
  UI.play('start');
});

socket.on('answer:wrong', ({ lockMs }) => {
  UI.play('wrong');
  flashStage('wrong');
  if (lastDigit !== null) keypad.mark(lastDigit, 'wrong');
  setFeed(`${lastDigit} is wrong! Locked for ${lockMs / 1000} seconds.`, 'bad');
  startLockout(lockMs);
});

socket.on('answer:invalid', ({ message }) => UI.toast(message, 'error'));

socket.on('opponent:answered', () => {
  setFeed(`😏 ${opponentName} guessed wrong and is locked out!`, '');
});

socket.on('round:end', ({ winner, scores, solution }) => {
  roundActive = false;
  state = 'between';
  stopClock();
  clearTimeout(lockTimer);
  $('lockout').hidden = true;
  keypad.setEnabled(false);
  renderScores(scores);
  keypad.mark(solution, 'correct');
  if (!winner) {
    showBanner("Time's up!", `Nobody scored · the answer was ${solution}`, 'neutral');
    UI.play('lose');
  } else if (winner !== opponentName) {
    showBanner('Round won!', `The answer was ${solution}`, 'win');
    flashStage('correct');
    UI.play('correct');
  } else {
    showBanner(`${winner} scores`, `The answer was ${solution}`, 'lose');
    UI.play('wrong');
  }
  setFeed('Next round starting soon…');
});

socket.on('api:error', ({ message }) => {
  setFeed(message, 'warn');
  if (!$('vs-splash').hidden) $('vs-sub').textContent = message;
});

socket.on('match:end', ({ winner, scores, reason, ratingChange, newRating }) => {
  state = 'over';
  roundActive = false;
  stopClock();
  clearTimeout(lockTimer);
  clearInterval(reconnectTimer);
  $('lockout').hidden = true;
  keypad.setEnabled(false);
  hideBanner();
  hideVsSplash();
  setFeed('Match over.');
  const { me, opp } = renderScores(scores);

  let title = 'Draw';
  let cls = 'draw';
  if (winner && winner !== opponentName) { title = 'Victory!'; cls = 'win'; }
  else if (winner) { title = 'Defeat'; cls = 'lose'; }
  UI.play(cls === 'win' ? 'win' : 'lose');

  const body = UI.el('div');
  body.appendChild(UI.el('div', 'final-score', `${me.score} – ${opp.score}`));
  const note = reason === 'opponent left' ? `${opponentName} left the match.` : `vs ${opponentName}`;
  body.appendChild(UI.el('p', 'overlay-text', note));
  if (ratingChange !== null) {
    const change = UI.el('div', 'rating-change', `Rating ${newRating} `);
    change.appendChild(UI.el('span', ratingChange >= 0 ? 'up' : 'down', `(${ratingChange >= 0 ? '+' : ''}${ratingChange})`));
    body.appendChild(change);
  }

  UI.openModal({
    title,
    titleClass: cls,
    body,
    buttons: [
      { label: 'Play again', keys: ['enter'], primary: true, run: () => { backToLobby(); findMatch(); } },
      { label: 'Menu', keys: ['escape'], run: () => { window.location.href = 'home.html'; } },
    ],
  });
  UI.fillHud(true); // show the new rating in the HUD
});

// The server called the match off (e.g. the Banana API is down). Nothing was saved.
socket.on('match:cancelled', ({ message }) => {
  state = 'over';
  resetArena();
  hideVsSplash();
  UI.play('lose');
  UI.openModal({
    title: 'Match cancelled',
    text: message,
    buttons: [{ label: 'OK', keys: ['enter'], primary: true, run: backToLobby }],
    onClose: backToLobby,
  });
});

socket.on('opponent:disconnected', ({ seconds }) => {
  let left = seconds;
  clearInterval(reconnectTimer);
  const show = () => setFeed(`⚠ ${opponentName} disconnected. Waiting ${left}s for them to come back…`, 'warn');
  show();
  reconnectTimer = setInterval(() => {
    left--;
    if (left <= 0) { clearInterval(reconnectTimer); return; }
    show();
  }, 1000);
});

socket.on('opponent:reconnected', () => {
  clearInterval(reconnectTimer);
  setFeed(`${opponentName} is back!`);
  UI.toast(`${opponentName} reconnected`, 'success');
});

// Sent to a player who reconnected: rebuild the arena from the server's state
socket.on('match:resume', ({ opponent, round, image, durationMs, scores, lockMs }) => {
  opponentName = opponent;
  hideVsSplash();
  showSection('arena');
  $('round-label').textContent = `Round ${round}/${ROUNDS}`;
  renderScores(scores);
  UI.toast(`Reconnected to your match against ${opponent}`, 'success');
  if (image) {
    state = 'playing';
    roundActive = true;
    $('puzzle').src = image;
    startClock(durationMs);
    if (lockMs > 0) startLockout(lockMs);
    else keypad.setEnabled(true);
    setFeed('Back in the game. Answer with 0–9!');
  } else {
    state = 'between';
    roundActive = false;
    keypad.setEnabled(false);
    setFeed('Next round starting soon…');
  }
});
