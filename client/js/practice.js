// Practice mode. Keyboard events: digits 0-9 answer straight away, N or Space loads a new
// puzzle, Esc goes back to the menu. Mouse and touch players use the on-screen keypad.
// The answer is checked by the server (fetch), so the solution never reaches the browser.
// Code drafted with help from Claude (Anthropic AI).
const $ = (id) => document.getElementById(id);

const stats = { solved: 0, streak: 0, best: 0 };
try { stats.best = Number(localStorage.getItem('bda-best-streak')) || 0; } catch (e) { /* storage blocked */ }

let busy = false;   // true while waiting for the server
let solved = false; // true once the current puzzle has been answered correctly

const keypad = UI.createKeypad($('keypad'), submitAnswer);

function bump(id) {
  const box = $(id);
  box.classList.remove('bump');
  void box.offsetWidth;
  box.classList.add('bump');
}

function renderStats() {
  $('solved').textContent = stats.solved;
  $('streak').textContent = stats.streak;
  $('best').textContent = stats.best;
}

function setResult(text, cls) {
  const line = $('result');
  line.className = 'result-line';
  void line.offsetWidth;
  if (cls) line.classList.add(cls);
  line.textContent = text;
}

function flashStage(kind) {
  const stage = $('stage');
  stage.classList.remove('flash-correct', 'flash-wrong');
  void stage.offsetWidth;
  stage.classList.add('flash-' + kind);
  setTimeout(() => stage.classList.remove('flash-' + kind), 700);
}

let nextTimer = null; // auto-load after a correct answer

async function loadPuzzle() {
  if (busy) return;
  clearTimeout(nextTimer);
  // Skipping a puzzle you have not solved ends your streak
  if ($('puzzle').hasAttribute('src') && !solved && stats.streak > 0) {
    stats.streak = 0;
    renderStats();
    UI.toast('Skipped. Streak reset.');
  }
  busy = true;
  solved = false;
  keypad.setEnabled(false);
  setResult('', '');
  $('stage-msg').textContent = '';
  $('puzzle').removeAttribute('src');
  $('loader').hidden = false;
  try {
    const res = await fetch('/api/practice/puzzle');
    if (res.status === 401) { UI.goLogin(); return; } // session expired
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not load a puzzle.');
    $('puzzle').src = data.image; // the "load" event below enables the keypad
  } catch (err) {
    busy = false;
    $('loader').hidden = true;
    $('stage-msg').textContent = err instanceof TypeError ? 'Cannot reach the server.' : err.message;
    setResult('Press N to try again', 'bad');
  }
}

// Image events: only let the player answer once they can actually see the puzzle
$('puzzle').addEventListener('load', () => {
  $('loader').hidden = true;
  busy = false;
  keypad.setEnabled(true);
});
$('puzzle').addEventListener('error', () => {
  if (!$('puzzle').hasAttribute('src')) return;
  $('loader').hidden = true;
  busy = false;
  $('stage-msg').textContent = 'The puzzle image did not load.';
  setResult('Press N for another puzzle', 'bad');
});

async function submitAnswer(digit) {
  if (busy || solved) return;
  busy = true;
  keypad.setEnabled(false);
  try {
    const res = await fetch('/api/practice/answer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ answer: digit }),
    });
    if (res.status === 401) { UI.goLogin(); return; }
    const data = await res.json();
    if (!res.ok) {
      setResult(data.error || 'Something went wrong.', 'bad');
      keypad.setEnabled(true);
      return;
    }
    if (data.correct) {
      solved = true;
      stats.solved++;
      stats.streak++;
      bump('stat-solved');
      bump('stat-streak');
      if (stats.streak > stats.best) {
        stats.best = stats.streak;
        bump('stat-best');
        try { localStorage.setItem('bda-best-streak', String(stats.best)); } catch (e) { /* storage blocked */ }
      }
      renderStats();
      keypad.mark(digit, 'correct');
      flashStage('correct');
      UI.play('correct');
      setResult(`Correct! It was ${digit}. Next puzzle…`, 'good');
      busy = false;
      nextTimer = setTimeout(loadPuzzle, 1400);
    } else {
      stats.streak = 0;
      renderStats();
      keypad.mark(digit, 'wrong');
      flashStage('wrong');
      UI.play('wrong');
      setResult(`${digit} is wrong. Try again!`, 'bad');
      busy = false;
      keypad.setEnabled(true);
    }
  } catch (err) {
    busy = false;
    setResult('Cannot reach the server.', 'bad');
    keypad.setEnabled(true);
  }
}

$('new-puzzle-btn').addEventListener('click', loadPuzzle);
UI.onKey(['n', ' '], 'New puzzle', () => { loadPuzzle(); }, 'N / Space');

renderStats();
loadPuzzle();
