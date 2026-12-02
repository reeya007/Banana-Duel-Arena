// Player profile. Uses ?id=... if given (opened from the Hall of Fame), otherwise the logged-in user.
// textContent only, never innerHTML. Keyboard: Esc goes back, D starts a duel.
// Code drafted with help from Claude (Anthropic AI).
const $ = (id) => document.getElementById(id);

// A fun title for each rating band
function rankTitle(rating) {
  if (rating >= 1200) return '👑 Top Banana';
  if (rating >= 1100) return '⚡ Split Specialist';
  if (rating >= 1000) return '🍌 Bunch Brawler';
  if (rating >= 900) return '🌱 Peel Rookie';
  return '🥚 Banana Sprout';
}

function formatDate(value) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function showMessage(text, isError) {
  $('message').textContent = text;
  $('message').className = 'empty' + (isError ? ' msg-error' : '');
  $('message').hidden = false;
}

async function loadProfile() {
  const params = new URLSearchParams(window.location.search);
  let id = params.get('id');
  const me = await UI.getMe();
  if (!me) { UI.goLogin(); return; }
  if (!id) id = me.id;

  // Opened from the Hall of Fame: Esc goes back there
  if (params.get('id')) {
    document.body.dataset.back = 'leaderboard.html';
    document.body.dataset.backLabel = 'Back to the Hall of Fame';
    $('back-label').textContent = 'Ranks';
  }

  try {
    const res = await fetch('/api/users/' + encodeURIComponent(id) + '/history');
    if (res.status === 401) { UI.goLogin(); return; }
    const data = await res.json();
    if (!res.ok) { showMessage(data.error || 'Could not load this profile.', true); return; }

    const isMe = String(me.id) === String(id);
    $('hud-title').textContent = isMe ? 'My Profile' : 'Player Profile';
    $('card').hidden = false;
    $('avatar').textContent = data.username[0].toUpperCase();
    $('name').textContent = data.username;
    $('rank-title').append('Rank: ', UI.el('strong', '', rankTitle(data.rating)));
    $('rating').textContent = data.rating;
    $('games').textContent = data.games;
    $('wins').textContent = data.wins;
    $('losses').textContent = data.games - data.wins;
    $('winrate').textContent = data.winRate + '%';
    if (data.games === 0) $('winbar').classList.add('none');
    // Let the bar grow after it is drawn so the CSS transition plays
    requestAnimationFrame(() => { $('winbar-fill').style.width = data.winRate + '%'; });

    if (data.history.length === 0) {
      showMessage(isMe ? 'No matches yet. Press D to jump into your first duel!' : 'No matches played yet.');
      return;
    }

    // Recent form: last 5 results as W / L / D badges
    $('form-title').hidden = false;
    data.history.slice(0, 5).forEach((m) => {
      const cls = m.result.toLowerCase();
      $('form-row').appendChild(UI.el('span', 'badge ' + cls, m.result[0]));
    });

    $('history-title').hidden = false;
    data.history.forEach((m) => {
      const cls = m.result.toLowerCase();
      const li = UI.el('li', cls);
      li.append(
        UI.el('span', 'badge ' + cls, m.result),
        UI.el('span', 'h-opp', 'vs ' + m.opponent),
        UI.el('span', 'h-score', m.score),
        UI.el('span', 'h-date', formatDate(m.date)),
      );
      $('rows').appendChild(li);
    });
  } catch (err) {
    showMessage('Could not load this profile. Check your connection.', true);
  }
}

UI.onKey(['d'], 'Start a duel', () => { window.location.href = 'duel.html'; }, 'D');
loadProfile();
