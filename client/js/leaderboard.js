// Hall of Fame: top 20 players, with a podium for the top 3. textContent only, never innerHTML.
// Keyboard events: Up/Down move between players, Enter opens a profile, R refreshes, Esc goes back.
// Code drafted with help from Claude (Anthropic AI).
const $ = (id) => document.getElementById(id);
const MEDALS = ['🥇', '🥈', '🥉'];

function profileLink(player) {
  return 'profile.html?id=' + encodeURIComponent(player.id);
}

function podiumSpot(player, rank, me) {
  const a = UI.el('a', `podium-spot p${rank}` + (me && me.id === player.id ? ' me' : ''));
  a.href = profileLink(player);
  a.append(
    UI.el('span', 'podium-medal', MEDALS[rank - 1]),
    UI.el('span', 'podium-name', player.username),
    UI.el('span', 'podium-rating', `★ ${player.rating}`),
    UI.el('span', 'podium-meta', `${player.wins} W · ${player.games} games`),
    UI.el('span', 'podium-block', String(rank)),
  );
  return a;
}

function rankRow(player, rank, me) {
  const li = UI.el('li');
  const a = UI.el('a', 'rank-row' + (me && me.id === player.id ? ' me' : ''));
  a.href = profileLink(player);
  const name = UI.el('span', 'rank-name', player.username);
  name.appendChild(UI.el('small', '', `${player.wins} wins · ${player.games} games`));
  a.append(
    UI.el('span', 'rank-no', `#${rank}`),
    UI.el('span', 'avatar', player.username[0].toUpperCase()),
    name,
    UI.el('span', 'rank-rating', `★ ${player.rating}`),
  );
  li.appendChild(a);
  return li;
}

async function loadLeaderboard() {
  const message = $('message');
  message.hidden = true;
  message.className = 'empty';
  $('podium').replaceChildren();
  $('rows').replaceChildren();
  try {
    const [res, me] = await Promise.all([fetch('/api/leaderboard'), UI.getMe()]);
    if (!res.ok) throw new Error('Bad response');
    const players = await res.json();
    if (players.length === 0) {
      message.textContent = 'No players yet. Be the first to climb the ranks!';
      message.hidden = false;
      return;
    }
    // Podium order on screen: 2nd, 1st, 3rd
    [1, 0, 2].forEach((i) => {
      $('podium').appendChild(players[i] ? podiumSpot(players[i], i + 1, me) : UI.el('div'));
    });
    players.slice(3).forEach((p, i) => $('rows').appendChild(rankRow(p, i + 4, me)));
  } catch (err) {
    message.textContent = 'Could not load the leaderboard. Press R to try again.';
    message.className = 'empty msg-error';
    message.hidden = false;
  }
}

// Move keyboard focus up or down the list of players
function moveFocus(step) {
  const links = [...document.querySelectorAll('.podium-spot, .rank-row')];
  // visual order: 1st, 2nd, 3rd, then the list
  links.sort((a, b) => rankOf(a) - rankOf(b));
  if (!links.length) return;
  const current = links.indexOf(document.activeElement);
  const next = current === -1 ? 0 : Math.min(links.length - 1, Math.max(0, current + step));
  links[next].focus();
  UI.play('tick');
}

function rankOf(link) {
  const podium = link.className.match(/\bp([123])\b/);
  if (podium) return Number(podium[1]);
  return Number(link.querySelector('.rank-no').textContent.slice(1));
}

UI.onKey(['ArrowDown', 's'], 'Next player', () => moveFocus(1), '↓ / S');
UI.onKey(['ArrowUp', 'w'], 'Previous player', () => moveFocus(-1), '↑ / W');
UI.onKey(['r'], 'Refresh', () => { UI.play('click'); loadLeaderboard(); }, 'R');

loadLeaderboard();
