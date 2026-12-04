// Main menu. Keyboard events: Up/Down (or W/S) move the selection, Enter or Space opens it,
// and the number keys 1-5 jump straight to an option. The mouse works too.
// Code drafted with help from Claude (Anthropic AI).
const items = [...document.querySelectorAll('.menu-item')];
let selected = 0;

function select(index, withSound) {
  selected = (index + items.length) % items.length; // wrap around at the top and bottom
  items.forEach((item, i) => item.classList.toggle('selected', i === selected));
  if (withSound) UI.play('tick');
}

function activate(index) {
  const item = items[index];
  if (!item) return;
  select(index);
  item.classList.add('pressed');
  UI.play('click');
  setTimeout(() => item.click(), 140); // short delay so the press animation is visible
}

UI.onKey(['ArrowDown', 's'], 'Next option', () => select(selected + 1, true), '↓ / S');
UI.onKey(['ArrowUp', 'w'], 'Previous option', () => select(selected - 1, true), '↑ / W');
UI.onKey(['Enter', ' '], 'Open selected option', () => activate(selected), 'Enter / Space');
UI.onKey(['1', '2', '3', '4', '5'], 'Jump to an option', (e) => activate(Number(e.key) - 1), '1 – 5');

items.forEach((item, i) => item.addEventListener('mouseenter', () => select(i)));
select(0);

UI.getMe().then((me) => {
  if (!me) return;
  const greeting = document.getElementById('greeting');
  greeting.append('Welcome back, ', UI.el('strong', '', me.username), '! Ready to duel?');
});
