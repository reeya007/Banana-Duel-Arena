// Title screen: log in / register form with live checks and clear red error messages.
// Keyboard events used here:
//  - submit event: pressing Enter in any box sends the form
//  - keydown/keyup on the password boxes: detects Caps Lock and shows a warning
//  - Left/Right arrows on the tabs: switch between "Log in" and "Register"
// The server checks everything again; these checks only give faster feedback.
// Code drafted with help from Claude (Anthropic AI).
const $ = (id) => document.getElementById(id);
let mode = 'login'; // or 'register'

// Each rule returns an error message, or '' when the value is fine
const RULES = {
  username(v) {
    if (!v) return 'Please enter a username.';
    if (mode === 'register') {
      if (v.length < 3) return 'Username must be at least 3 characters.';
      if (v.length > 20) return 'Username can be at most 20 characters.';
      if (!/^[A-Za-z0-9_]+$/.test(v)) return 'Only letters, numbers and _ are allowed (no spaces).';
    }
    return '';
  },
  password(v) {
    if (!v) return 'Please enter your password.';
    if (mode === 'register') {
      if (v.length < 8) return `Password must be at least 8 characters (${v.length}/8).`;
      if (v.length > 72) return 'Password can be at most 72 characters.';
    }
    return '';
  },
  confirm(v) {
    if (mode !== 'register') return '';
    if (!v) return 'Please type your password again.';
    if (v !== $('password').value) return 'Passwords do not match.';
    return '';
  },
};

const fieldValue = (name) => (name === 'username' ? $(name).value.trim() : $(name).value);
const activeFields = () => (mode === 'register' ? ['username', 'password', 'confirm'] : ['username', 'password']);

/* ---------- Showing errors ---------- */
function setFieldError(name, message, highlightOnly) {
  const bad = Boolean(message) || highlightOnly;
  $('field-' + name).classList.toggle('invalid', bad);
  $(name).setAttribute('aria-invalid', String(bad));
  $(name + '-error').textContent = message || '';
}

function validate(name) {
  const message = RULES[name](fieldValue(name));
  setFieldError(name, message);
  return !message;
}

function showAlert(type, text) {
  const alert = $('alert');
  alert.className = 'alert alert-' + type;
  alert.textContent = text;
  alert.hidden = false;
}

function hideAlert() { $('alert').hidden = true; }

function shakePanel() {
  const panel = $('auth-panel');
  panel.classList.remove('shake');
  void panel.offsetWidth; // restart the animation
  panel.classList.add('shake');
}

function clearErrors() {
  ['username', 'password', 'confirm'].forEach((n) => setFieldError(n, ''));
  hideAlert();
}

/* ---------- Tabs: Log in / Register ---------- */
function setMode(next) {
  mode = next;
  const isRegister = mode === 'register';
  $('tab-login').setAttribute('aria-selected', String(!isRegister));
  $('tab-register').setAttribute('aria-selected', String(isRegister));
  $('tab-login').tabIndex = isRegister ? -1 : 0;
  $('tab-register').tabIndex = isRegister ? 0 : -1;
  $('field-confirm').hidden = !isRegister;
  $('username-hint').hidden = !isRegister;
  $('password').autocomplete = isRegister ? 'new-password' : 'current-password';
  $('password').placeholder = isRegister ? 'At least 8 characters' : 'Your password';
  $('submit-btn').textContent = isRegister ? 'Create account' : 'Log in';
  clearErrors();
}

$('tab-login').addEventListener('click', () => setMode('login'));
$('tab-register').addEventListener('click', () => setMode('register'));
// Arrow keys move between the two tabs (standard keyboard pattern for tabs)
document.querySelector('.tabs').addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  e.preventDefault();
  setMode(mode === 'login' ? 'register' : 'login');
  $(mode === 'login' ? 'tab-login' : 'tab-register').focus();
  UI.play('tick');
});

/* ---------- Live feedback while typing ---------- */
['username', 'password', 'confirm'].forEach((name) => {
  $(name).addEventListener('input', () => {
    hideAlert();
    // Once a field shows an error, re-check it on every key so the red text disappears as soon as it is fixed
    if ($('field-' + name).classList.contains('invalid')) validate(name);
    if (name === 'password' && $('field-confirm').classList.contains('invalid')) validate('confirm');
  });
  // Check a field when the player leaves it (only if they typed something)
  $(name).addEventListener('blur', () => { if (fieldValue(name)) validate(name); });
});

// Caps Lock warning: getModifierState tells us if Caps Lock is on for this key event
function checkCapsLock(e) {
  if (e.getModifierState) $('caps-warning').hidden = !e.getModifierState('CapsLock');
}
['password', 'confirm'].forEach((name) => {
  $(name).addEventListener('keydown', checkCapsLock);
  $(name).addEventListener('keyup', checkCapsLock);
  $(name).addEventListener('blur', () => { $('caps-warning').hidden = true; });
});

// Show / hide password
$('peek-btn').addEventListener('click', () => {
  const show = $('password').type === 'password';
  $('password').type = show ? 'text' : 'password';
  $('confirm').type = show ? 'text' : 'password';
  $('peek-btn').textContent = show ? 'Hide' : 'Show';
  $('peek-btn').setAttribute('aria-pressed', String(show));
  $('peek-btn').setAttribute('aria-label', show ? 'Hide password' : 'Show password');
});

/* ---------- Talking to the server ---------- */
async function post(url, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  let data = {};
  try { data = await res.json(); } catch (e) { /* not JSON */ }
  return { ok: res.ok, status: res.status, data };
}

function showServerError({ status, data }) {
  UI.play('wrong');
  shakePanel();
  // The server can point at a field, e.g. { fields: { username: 'That username is already taken.' } }
  const fields = data.fields || {};
  Object.keys(fields).forEach((name) => { if ($('field-' + name)) setFieldError(name, fields[name]); });
  if (status === 401) {
    // Wrong username or password: we do not say which one, so highlight both
    setFieldError('username', '', true);
    setFieldError('password', '', true);
    $('password').value = '';
    $('password').focus();
  } else {
    const first = Object.keys(fields)[0];
    if (first && $(first)) $(first).focus();
  }
  let message = data.error;
  if (!message && status === 429) message = 'Too many attempts. Please wait a few minutes and try again.';
  showAlert('error', message || 'Something went wrong. Please try again.');
}

function setBusy(busy) {
  $('submit-btn').disabled = busy;
  if (busy) $('submit-btn').textContent = 'Please wait…';
  else $('submit-btn').textContent = mode === 'register' ? 'Create account' : 'Log in';
}

// Submit event: fired by clicking the button OR pressing Enter in any box
$('auth-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  hideAlert();
  const invalid = activeFields().filter((name) => !validate(name));
  if (invalid.length) {
    UI.play('wrong');
    shakePanel();
    $(invalid[0]).focus();
    return;
  }

  const username = fieldValue('username');
  const password = $('password').value;
  setBusy(true);
  try {
    if (mode === 'register') {
      const reg = await post('/api/auth/register', { username, password });
      if (!reg.ok) { showServerError(reg); return; }
      showAlert('success', 'Account created! Logging you in…');
    }
    const login = await post('/api/auth/login', { username, password });
    if (!login.ok) { showServerError(login); return; }
    UI.play('start');
    window.location.href = '/home.html';
  } catch (err) {
    UI.play('wrong');
    shakePanel();
    showAlert('error', 'Cannot reach the server. Check that it is running and try again.');
  } finally {
    setBusy(false);
  }
});

$('username').focus();
