// Everything under /api/matches
import express from 'express';
import config from '../config.js';
import { Match, Ball, Prediction, ChatMessage, Summary } from '../models.js';
import { requireAuth, requireAdmin, readToken } from '../auth.js';
import { buildScorecard, VALID_BUCKETS } from '../scoreboard.js';
import { getOpenOver, checkPredictionAllowed, getLeaderboard } from '../predictions.js';
import { askMatch, moderateMessage } from '../ai.js';
import { allowRequest, secondsUntilAllowed } from '../rateLimit.js';
import { publish } from '../pubsub.js';
import { countViewers } from '../hub.js';
import { stats } from '../stats.js';

const router = express.Router();

// Removes MongoDB's internal fields before sending a ball to the browser.
function cleanBall(ball) {
  const { _id, __v, ...fields } = ball;
  return fields;
}

// Loads the match for every route that has :id, or answers 404.
router.param('id', async (req, res, next, id) => {
  const match = await Match.findById(id).lean();
  if (!match) return res.status(404).json({ error: 'Match not found' });
  req.match = match;
  next();
});

// Short info about a match: latest score and sequence number.
async function matchSummary(match) {
  const lastBall = await Ball.findOne({ matchId: match._id }).sort({ seq: -1 }).lean();
  return {
    id: match._id,
    title: match.title,
    teams: match.teams,
    status: 'live',
    oversPerInnings: config.oversPerInnings,
    lastSeq: lastBall ? lastBall.seq : 0,
    game: lastBall ? lastBall.game : null,
    innings: lastBall ? lastBall.innings : null,
    battingTeam: lastBall ? lastBall.battingTeam : null,
    score: lastBall ? lastBall.score : null,
    target: lastBall ? lastBall.target : null,
    viewers: countViewers(match._id),
  };
}

// GET /api/matches
router.get('/', async (req, res) => {
  const matches = await Match.find().lean();
  const list = [];
  for (const match of matches) list.push(await matchSummary(match));
  res.json({ matches: list });
});

// GET /api/matches/:id  -> everything the page needs on first load
router.get('/:id', async (req, res) => {
  const info = await matchSummary(req.match);
  // The last 30 balls of the current game, for the feed.
  const recent = info.game
    ? await Ball.find({ matchId: req.match._id, game: info.game }).sort({ seq: -1 }).limit(30).lean()
    : [];
  res.json({
    match: info,
    recentBalls: recent.reverse().map(cleanBall),
    openOver: await getOpenOver(req.match._id),
  });
});

// GET /api/matches/:id/balls?since=<seq>  -> every ball after seq, in order
router.get('/:id/balls', async (req, res) => {
  const since = Number(req.query.since) || 0;
  const balls = await Ball.find({ matchId: req.match._id, seq: { $gt: since } })
    .sort({ seq: 1 })
    .lean();
  res.json({ balls: balls.map(cleanBall) });
});

// GET /api/matches/:id/scorecard  -> full scorecard of the current game
router.get('/:id/scorecard', async (req, res) => {
  const lastBall = await Ball.findOne({ matchId: req.match._id }).sort({ seq: -1 }).lean();
  if (!lastBall) return res.json({ game: null, innings: [] });
  const balls = await Ball.find({ matchId: req.match._id, game: lastBall.game }).sort({ seq: 1 }).lean();
  res.json({
    game: lastBall.game,
    result: lastBall.result,
    target: lastBall.target,
    innings: buildScorecard(balls),
  });
});

// GET /api/matches/:id/summaries  -> AI innings summaries (newest first)
router.get('/:id/summaries', async (req, res) => {
  const summaries = await Summary.find({ matchId: req.match._id }).sort({ createdAt: -1 }).limit(10).lean();
  res.json({ summaries: summaries.map(cleanBall) });
});

// ---------- Predictions ----------

// POST /api/matches/:id/predictions  { innings, over, bucket }
router.post('/:id/predictions', requireAuth, async (req, res) => {
  const { bucket } = req.body || {};
  const innings = Number(req.body?.innings);
  const over = Number(req.body?.over);

  if (!VALID_BUCKETS.includes(bucket)) {
    return res.status(400).json({ error: 'bucket must be "0-5", "6-10" or "11+"' });
  }

  const open = await getOpenOver(req.match._id);
  const problem = checkPredictionAllowed(open, innings, over);
  if (problem) {
    const status = problem.includes('locked') ? 409 : 400;
    return res.status(status).json({ error: problem, openOver: open });
  }

  try {
    const prediction = await Prediction.create({
      matchId: req.match._id,
      game: open.game,
      innings,
      over,
      userId: req.user.userId,
      userName: req.user.name,
      bucket,
    });
    res.status(201).json({ prediction });
  } catch (err) {
    // 11000 = MongoDB "duplicate key": the unique index stopped a 2nd prediction.
    if (err.code === 11000) {
      return res.status(409).json({ error: 'You already predicted this over' });
    }
    throw err;
  }
});

// GET /api/matches/:id/predictions/me  -> my predictions in the current game
router.get('/:id/predictions/me', requireAuth, async (req, res) => {
  const open = await getOpenOver(req.match._id);
  const predictions = await Prediction.find({
    matchId: req.match._id,
    userId: req.user.userId,
    game: open.game,
  })
    .sort({ innings: -1, over: -1 })
    .lean();
  res.json({ predictions, openOver: open });
});

// GET /api/matches/:id/leaderboard
router.get('/:id/leaderboard', async (req, res) => {
  res.json({ leaderboard: await getLeaderboard(req.match._id) });
});

// ---------- Fan chat ----------

// GET /api/matches/:id/chat  -> latest 50 messages (blocked ones hidden)
router.get('/:id/chat', async (req, res) => {
  const messages = await ChatMessage.find({ matchId: req.match._id, blocked: false })
    .sort({ createdAt: -1 })
    .limit(50)
    .lean();
  res.json({
    messages: messages.reverse().map((m) => ({
      id: String(m._id),
      userName: m.userName,
      text: m.text,
      createdAt: m.createdAt,
    })),
  });
});

// POST /api/matches/:id/chat  { text }
router.post('/:id/chat', requireAuth, async (req, res) => {
  const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  if (text.length < 1 || text.length > 280) {
    return res.status(400).json({ error: 'Message must be 1 to 280 characters' });
  }

  // 1. Rate limit: 5 messages per 10 seconds per user.
  const key = `chat:${req.user.userId}`;
  if (!allowRequest(key, 5, 10000)) {
    const wait = secondsUntilAllowed(key, 10000);
    res.set('Retry-After', String(wait));
    stats.chat.rateLimited += 1;
    return res.status(429).json({ error: `Slow down! You can send 5 messages every 10 seconds. Try again in ${wait}s.` });
  }

  // 2. Moderation: word list + AI.
  const verdict = await moderateMessage(text);
  if (!verdict.allowed) {
    await ChatMessage.create({
      matchId: req.match._id,
      userId: req.user.userId,
      userName: req.user.name,
      text,
      blocked: true,
      blockReason: verdict.reason,
    });
    stats.chat.blocked += 1;
    return res.status(422).json({ error: 'Message blocked by moderation', reason: verdict.reason });
  }

  // 3. Save and send to every fan in real time.
  const saved = await ChatMessage.create({
    matchId: req.match._id,
    userId: req.user.userId,
    userName: req.user.name,
    text,
  });
  const message = { id: String(saved._id), userName: saved.userName, text: saved.text, createdAt: saved.createdAt };
  publish({ matchId: req.match._id, message: { type: 'chat', message } });
  stats.chat.sent += 1;
  res.status(201).json({ message });
});

// ---------- Ask the match ----------

// POST /api/matches/:id/ask  { question }  -> { answer }
router.post('/:id/ask', async (req, res) => {
  const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
  if (question.length < 2 || question.length > 300) {
    return res.status(400).json({ error: 'Question must be 2 to 300 characters' });
  }

  // Login is optional here; limit each user (or IP address) to 20 a minute.
  const user = readToken(req);
  const key = `ask:${user ? user.userId : req.ip}`;
  if (!allowRequest(key, 20, 60000)) {
    return res.status(429).json({ error: 'Too many questions. Please wait a minute.' });
  }

  const { answer, source, basedOn } = await askMatch(req.match._id, question);
  res.json({ answer, source, basedOn });
});

// ---------- Admin ----------

// GET /api/matches/:id/moderation  -> blocked chat messages, for admins
router.get('/:id/moderation', requireAuth, requireAdmin, async (req, res) => {
  const blocked = await ChatMessage.find({ matchId: req.match._id, blocked: true })
    .sort({ createdAt: -1 })
    .limit(50)
    .lean();
  const total = await ChatMessage.countDocuments({ matchId: req.match._id });
  res.json({
    totalMessages: total,
    blockedCount: await ChatMessage.countDocuments({ matchId: req.match._id, blocked: true }),
    blocked: blocked.map((m) => ({
      id: String(m._id),
      userName: m.userName,
      text: m.text,
      reason: m.blockReason,
      createdAt: m.createdAt,
    })),
  });
});

// POST /api/matches/:id/simulate  { action: "ball" | "restart" | "speed", speedMs }
router.post('/:id/simulate', requireAuth, requireAdmin, async (req, res) => {
  const action = req.body?.action || 'ball';
  if (!['ball', 'restart', 'speed'].includes(action)) {
    return res.status(400).json({ error: 'action must be "ball", "restart" or "speed"' });
  }
  // Sent as an event so it reaches the server that runs the simulator.
  publish({ control: { matchId: req.match._id, action, speedMs: req.body?.speedMs } });
  res.json({ ok: true, action });
});

export default router;
