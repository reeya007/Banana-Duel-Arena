// Express setup, middleware and session config.
require('dotenv').config();
const http = require('http');
const express = require('express');
const session = require('express-session');
const SQLiteStore = require('connect-sqlite3')(session);
const helmet = require('helmet');
const path = require('path');

// Stop straight away with a clear message instead of failing later with a confusing error
if (!process.env.SESSION_SECRET) {
  console.error('SESSION_SECRET is missing. Copy .env.example to .env and set a long random secret.');
  process.exit(1);
}

const app = express();

// helmet adds security headers. Images are allowed from other sites because the Banana puzzle image is hosted elsewhere.
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      ...helmet.contentSecurityPolicy.getDefaultDirectives(),
      'img-src': ["'self'", 'data:', 'https:', 'http:'],
      'upgrade-insecure-requests': null,
    },
  },
}));
app.use(express.json({ limit: '10kb' })); // our requests are tiny, so refuse big bodies

// Kept in a variable so Socket.IO can share the same session
const sessionMiddleware = session({
  store: new SQLiteStore({ db: 'sessions.sqlite', dir: '.' }),
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 2 * 60 * 60 * 1000,
  },
});
app.use(sessionMiddleware);

app.use('/api/auth', require('./routes/auth'));
app.use('/api/practice', require('./routes/practice'));
app.use('/api/leaderboard', require('./routes/leaderboard'));
app.use('/api/users', require('./routes/users'));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' })); // unknown API route

// Already logged in? Skip the title screen and go straight to the main menu
app.get(['/', '/index.html'], (req, res, next) => {
  if (req.session.userId) return res.redirect('/home.html');
  next();
});

// Protected pages: redirect to login if there is no session (must come before static files)
app.get(['/home.html', '/practice.html', '/duel.html', '/profile.html'], (req, res, next) => {
  if (!req.session.userId) return res.redirect('/index.html');
  next();
});
app.use(express.static(path.join(__dirname, '..', 'client')));

// Last stop for errors: log the details on the server, send a short JSON message (no stack trace) to the browser
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON in request' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Request is too large' });
  console.error('[Server error]', err);
  res.status(500).json({ error: 'Something went wrong on the server. Please try again.' });
});

const PORT = process.env.PORT || 3000;
const server = http.createServer(app);
require('./socket')(server, sessionMiddleware);
server.listen(PORT, () => console.log(`Server running at http://localhost:${PORT}`));
