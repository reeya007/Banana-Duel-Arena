const express = require('express');
const bcrypt = require('bcrypt');
const rateLimit = require('express-rate-limit');
const { body, validationResult } = require('express-validator');
const db = require('../db/database');
const requireAuth = require('../middleware/requireAuth');

const router = express.Router();
// A hash made once at start-up, so an unknown username costs the same time as a wrong password
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 12);

// Brute-force protection: 5 failed login attempts per 15 minutes per IP
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  skipSuccessfulRequests: true, // only failed attempts count
  message: { error: 'Too many failed log-in attempts. Please wait 15 minutes and try again.' },
});

// bcrypt is slow on purpose, so creating accounts is limited too (stops someone flooding the server)
const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 20,
  skipFailedRequests: true, // only accounts that were actually created count
  message: { error: 'Too many accounts created from this network. Please try again later.' },
});

// Server-side validation with a clear message for each field
const registerRules = [
  body('username').isString().withMessage('Please enter a username.').bail()
    .trim()
    .notEmpty().withMessage('Please enter a username.').bail()
    .isLength({ min: 3, max: 20 }).withMessage('Username must be 3-20 characters long.').bail()
    .matches(/^[A-Za-z0-9_]+$/).withMessage('Only letters, numbers and _ are allowed (no spaces).'),
  body('password').isString().withMessage('Please enter a password.').bail()
    .isLength({ min: 8, max: 72 }).withMessage('Password must be 8-72 characters long.'),
];

// Login only checks that something sensible was sent; it does not reveal the password rules
const loginRules = [
  body('username').isString().bail().trim().isLength({ min: 1, max: 20 }),
  body('password').isString().bail().isLength({ min: 1, max: 72 }),
];

// Turns express-validator errors into { username: '...', password: '...' } so the form can show them per field
function fieldErrors(req) {
  const fields = {};
  validationResult(req).array().forEach((e) => {
    if (e.path && !fields[e.path]) fields[e.path] = e.msg;
  });
  return fields;
}

const TAKEN = {
  error: 'That username is already taken.',
  fields: { username: 'That username is already taken. Try another one.' },
};

router.post('/register', registerLimiter, registerRules, async (req, res, next) => {
  const fields = fieldErrors(req);
  if (Object.keys(fields).length) {
    return res.status(400).json({ error: 'Please fix the highlighted fields.', fields });
  }
  const { username, password } = req.body;
  try {
    // COLLATE NOCASE: "Bob" and "bob" count as the same name, so players cannot impersonate each other
    if (db.prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE').get(username)) {
      return res.status(409).json(TAKEN);
    }
    const hash = await bcrypt.hash(password, 12); // salted, cost 12
    db.prepare('INSERT INTO users (username, password_hash) VALUES (?, ?)').run(username, hash);
    res.status(201).json({ message: 'Account created' });
  } catch (err) {
    // Two people registered the same name at the same moment: the UNIQUE constraint catches it
    if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json(TAKEN);
    next(err);
  }
});

router.post('/login', loginLimiter, loginRules, async (req, res, next) => {
  if (!validationResult(req).isEmpty()) {
    return res.status(400).json({ error: 'Please enter your username and password.' });
  }
  const { username, password } = req.body;
  try {
    const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
    const match = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH);
    if (!user || !match) return res.status(401).json({ error: 'Wrong username or password.' });

    // New session ID on login prevents session fixation
    req.session.regenerate((err) => {
      if (err) return next(err);
      req.session.userId = user.id;
      req.session.username = user.username;
      res.json({ username: user.username });
    });
  } catch (err) {
    next(err);
  }
});

router.post('/logout', requireAuth, (req, res) => {
  req.session.destroy(() => {
    res.clearCookie('connect.sid');
    res.json({ message: 'Logged out' });
  });
});

// Who is logged in, with their current rating (used by the HUD player badge)
router.get('/me', requireAuth, (req, res) => {
  const user = db.prepare('SELECT id, username, rating FROM users WHERE id = ?').get(req.session.userId);
  if (!user) return res.status(401).json({ error: 'Please log in first' });
  res.json(user);
});

module.exports = router;
