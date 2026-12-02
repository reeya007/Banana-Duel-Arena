// Practice mode. The solution is kept in server memory only (not in the session database).
const express = require('express');
const rateLimit = require('express-rate-limit');
const { body, validationResult } = require('express-validator');
const requireAuth = require('../middleware/requireAuth');
const { getPuzzle } = require('../services/bananaService');

const router = express.Router();
const practiceSolutions = new Map(); // userId -> solution

// Every new puzzle calls the Banana API, so stop one player from hammering it
const puzzleLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  message: { error: 'Slow down! Too many new puzzles. Wait a moment and try again.' },
});

router.get('/puzzle', requireAuth, puzzleLimiter, async (req, res) => {
  try {
    const puzzle = await getPuzzle();
    practiceSolutions.set(req.session.userId, puzzle.solution); // stays on the server
    res.json({ image: puzzle.image });                           // browser gets the image only
  } catch (err) {
    res.status(502).json({ error: 'Puzzle service busy. Press N to try again.' });
  }
});

router.post('/answer', requireAuth, body('answer').isInt({ min: 0, max: 9 }), (req, res) => {
  if (!validationResult(req).isEmpty()) {
    return res.status(400).json({ error: 'Answer must be a digit from 0 to 9' });
  }
  const solution = practiceSolutions.get(req.session.userId);
  if (solution === undefined) {
    return res.status(400).json({ error: 'Get a new puzzle first' });
  }
  const correct = Number(req.body.answer) === solution;
  if (correct) practiceSolutions.delete(req.session.userId); // each puzzle can only be solved once
  res.json({ correct });
});

module.exports = router;
