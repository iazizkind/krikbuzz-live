// Contract tests: call the real API (with a temporary in-memory MongoDB)
// exactly the way the hackathon tests will.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import WebSocket from 'ws';
import { connectDatabase, disconnectDatabase } from '../server/db.js';
import { createApp } from '../server/app.js';
import { Match, User, Ball, Prediction } from '../server/models.js';
import { startHub, stopHub, broadcastLocal } from '../server/hub.js';
import { startPubSub, stopPubSub } from '../server/pubsub.js';
import { startSimulator, stopSimulator, bowlOneBall, runControl, deleteOldBalls } from '../server/simulator.js';
import { buildScorecard } from '../server/scoreboard.js';
import { resetRateLimits } from '../server/rateLimit.js';
import { setupPush } from '../server/push.js';

let server;
let port;
let fanToken;
let adminToken;

// Waits until check() returns true (or gives up after `ms`).
async function waitFor(check, ms = 3000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return false;
}

async function bowl(count) {
  for (let i = 0; i < count; i++) await bowlOneBall();
}

beforeAll(async () => {
  await connectDatabase();
  await Match.create({ _id: 'demo', title: 'A vs B', teams: ['A', 'B'] });
  await User.create({
    email: 'admin@test.com',
    passwordHash: await bcrypt.hash('admin123', 10),
    name: 'Admin',
    role: 'admin',
  });

  await setupPush();
  await startPubSub((event) => {
    if (event.control) runControl(event.control);
    else broadcastLocal(event.matchId, event.message);
  });

  server = http.createServer(createApp());
  startHub(server);
  await new Promise((resolve) => server.listen(0, resolve));
  port = server.address().port;

  // We bowl balls by hand in the tests, so stop the automatic timer.
  await startSimulator('demo');
  stopSimulator();
});

afterAll(async () => {
  stopHub();
  await new Promise((resolve) => server.close(resolve));
  await stopPubSub();
  await disconnectDatabase();
});

describe('health and auth', () => {
  it('GET /api/health', async () => {
    const res = await request(server).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('signs up a fan and returns a token', async () => {
    const res = await request(server)
      .post('/api/auth/signup')
      .send({ email: 'fan@test.com', password: 'secret123', name: 'Fan One', role: 'admin' });
    expect(res.status).toBe(201);
    expect(res.body.token).toBeTruthy();
    // Sending role: "admin" must NOT make you an admin.
    expect(res.body.user).toMatchObject({ email: 'fan@test.com', name: 'Fan One', role: 'fan' });
    expect(res.body.user.passwordHash).toBeUndefined();
    fanToken = res.body.token;
  });

  it('rejects a duplicate email and bad input', async () => {
    const dup = await request(server)
      .post('/api/auth/signup')
      .send({ email: 'fan@test.com', password: 'secret123', name: 'Again' });
    expect(dup.status).toBe(409);
    const bad = await request(server).post('/api/auth/signup').send({ email: 'nope', password: '1', name: '' });
    expect(bad.status).toBe(400);
  });

  it('logs in, and refuses a wrong password', async () => {
    const ok = await request(server).post('/api/auth/login').send({ email: 'fan@test.com', password: 'secret123' });
    expect(ok.status).toBe(200);
    expect(ok.body.token).toBeTruthy();
    expect(ok.body.user.role).toBe('fan');

    const wrong = await request(server).post('/api/auth/login').send({ email: 'fan@test.com', password: 'nope123' });
    expect(wrong.status).toBe(401);

    const admin = await request(server).post('/api/auth/login').send({ email: 'admin@test.com', password: 'admin123' });
    adminToken = admin.body.token;
  });

  it('simulate is admin only', async () => {
    const noToken = await request(server).post('/api/matches/demo/simulate').send({ action: 'ball' });
    expect(noToken.status).toBe(401);

    const fan = await request(server)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ action: 'ball' });
    expect(fan.status).toBe(403);

    const admin = await request(server)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'ball' });
    expect(admin.status).toBe(200);
    // The admin's ball is bowled in the background; wait for it.
    expect(await waitFor(async () => (await Ball.countDocuments()) === 1)).toBe(true);
  });
});

describe('balls and scoreboard', () => {
  it('stores balls with increasing seq and replays them with ?since', async () => {
    await bowl(10);
    const all = await request(server).get('/api/matches/demo/balls?since=0');
    expect(all.status).toBe(200);
    const seqs = all.body.balls.map((b) => b.seq);
    expect(seqs.length).toBeGreaterThanOrEqual(10);
    // 1, 2, 3 ... with no gaps
    seqs.forEach((seq, i) => expect(seq).toBe(i + 1));

    const after = await request(server).get('/api/matches/demo/balls?since=5');
    expect(after.body.balls[0].seq).toBe(6);
    expect(after.body.balls.length).toBe(seqs.length - 5);
  });

  it('the score on each ball matches a scorecard rebuilt from all balls', async () => {
    const balls = await Ball.find({ matchId: 'demo', game: 1 }).sort({ seq: 1 }).lean();
    const last = balls[balls.length - 1];
    const card = buildScorecard(balls);
    const inn = card[last.innings - 1];
    expect(last.score.runs).toBe(inn.runs);
    expect(last.score.wickets).toBe(inn.wickets);
    expect(last.score.overs).toBe(inn.overs);
  });

  it('lists matches and returns 404 for an unknown match', async () => {
    const list = await request(server).get('/api/matches');
    expect(list.body.matches[0].id).toBe('demo');
    const missing = await request(server).get('/api/matches/nope/balls');
    expect(missing.status).toBe(404);
  });
});

describe('predictions and leaderboard', () => {
  it('accepts one prediction per over, rejects duplicates and locked overs', async () => {
    const open = (await request(server).get('/api/matches/demo')).body.openOver;

    const first = await request(server)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ innings: open.innings, over: open.over, bucket: '6-10' });
    expect(first.status).toBe(201);

    const again = await request(server)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ innings: open.innings, over: open.over, bucket: '0-5' });
    expect(again.status).toBe(409);

    const badBucket = await request(server)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ innings: 1, over: 1, bucket: '99' });
    expect(badBucket.status).toBe(400);

    // Over 0 of innings 1 has already started -> locked.
    const locked = await request(server)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ innings: 1, over: 0, bucket: '0-5' });
    expect(locked.status).toBe(409);

    const noLogin = await request(server)
      .post('/api/matches/demo/predictions')
      .send({ innings: open.innings, over: open.over, bucket: '0-5' });
    expect(noLogin.status).toBe(401);
  });

  it('scores the prediction after the over and updates the leaderboard', async () => {
    // Bowl until our predicted over is finished.
    const prediction = await Prediction.findOne({});
    const finished = await waitFor(async () => {
      await bowlOneBall();
      const p = await Prediction.findById(prediction._id);
      return p.scored;
    }, 20000);
    expect(finished).toBe(true);

    const scored = await Prediction.findById(prediction._id);
    expect([0, 3, 10]).toContain(scored.points);

    const board = await request(server).get('/api/matches/demo/leaderboard');
    expect(board.status).toBe(200);
    expect(board.body.leaderboard[0]).toMatchObject({ name: 'Fan One', points: scored.points });
  });
});

describe('fan chat', () => {
  it('allows 5 messages per 10 seconds, then answers 429', async () => {
    resetRateLimits();
    for (let i = 1; i <= 5; i++) {
      const res = await request(server)
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${fanToken}`)
        .send({ text: `Great match! #${i}` });
      expect(res.status).toBe(201);
    }
    const sixth = await request(server)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ text: 'One more' });
    expect(sixth.status).toBe(429);
  });

  it('blocks abuse with 422', async () => {
    resetRateLimits();
    const res = await request(server)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ text: 'you are a bloody chutiya' });
    expect(res.status).toBe(422);

    const history = await request(server).get('/api/matches/demo/chat');
    expect(history.body.messages.some((m) => m.text.includes('chutiya'))).toBe(false);
  });

  it('needs a login to chat', async () => {
    const res = await request(server).post('/api/matches/demo/chat').send({ text: 'hi' });
    expect(res.status).toBe(401);
  });
});

describe('ask the match', () => {
  it('answers from stored data', async () => {
    const res = await request(server).post('/api/matches/demo/ask').send({ question: 'Who is the top scorer?' });
    expect(res.status).toBe(200);
    expect(typeof res.body.answer).toBe('string');
    expect(res.body.answer).toMatch(/top scorer/);
    // It also says which data it used.
    expect(res.body.basedOn.seq).toBeGreaterThan(0);
    expect(res.body.source).toBe('rules'); // no AI key in tests
  });

  it('refuses questions the data cannot answer', async () => {
    const res = await request(server)
      .post('/api/matches/demo/ask')
      .send({ question: "What is Aarav Mehta's career batting average?" });
    expect(res.body.answer).toMatch(/I don't have data/);
  });
});

describe('websocket', () => {
  // Opens a socket and collects ball messages.
  function connect(query) {
    const socket = new WebSocket(`ws://localhost:${port}/ws?${query}`);
    const balls = [];
    socket.on('message', (data) => {
      const msg = JSON.parse(data.toString());
      if (msg.type === 'ball') balls.push(msg);
    });
    return { socket, balls };
  }

  it('replays every missed ball in order, then sends live balls', async () => {
    const lastSeq = (await Ball.findOne({}).sort({ seq: -1 })).seq;

    const { socket, balls } = connect('matchId=demo&since=3');
    await new Promise((resolve) => socket.on('open', resolve));

    // Replay: 4 ... lastSeq
    expect(await waitFor(() => balls.length === lastSeq - 3)).toBe(true);

    // A live ball arrives after the replay
    await bowl(2);
    expect(await waitFor(() => balls.length === lastSeq - 3 + 2)).toBe(true);

    const seqs = balls.map((b) => b.seq);
    seqs.forEach((seq, i) => expect(seq).toBe(4 + i)); // in order, no gaps, no duplicates
    expect(balls[0].type).toBe('ball');
    socket.close();
  });

  it('sends each new ball to every connected fan', async () => {
    const fans = [];
    for (let i = 0; i < 10; i++) fans.push(connect('matchId=demo'));
    await Promise.all(fans.map((f) => new Promise((resolve) => f.socket.on('open', resolve))));
    await new Promise((r) => setTimeout(r, 100));

    await bowl(1);
    const everyoneGotIt = await waitFor(() => fans.every((f) => f.balls.length === 1));
    expect(everyoneGotIt).toBe(true);
    fans.forEach((f) => f.socket.close());
  });
});

describe('simulator recovery', () => {
  it('keeps bowling after another server saved a ball with the next number', async () => {
    await bowlOneBall();
    const last = await Ball.findOne({ matchId: 'demo' }).sort({ seq: -1 }).lean();
    // During a Render update the old server is still bowling for a few seconds.
    const { _id, ...fields } = last;
    await Ball.create({ ...fields, seq: last.seq + 1 });

    await bowlOneBall(); // this number is taken, so this one fails
    await bowlOneBall(); // this one must work again
    const newest = await Ball.findOne({ matchId: 'demo' }).sort({ seq: -1 }).lean();
    expect(newest.seq).toBe(last.seq + 2);
  });
});

describe('clean-up of old balls', () => {
  it('keeps the latest 20 games and never touches another match', async () => {
    const balls = [];
    for (let game = 1; game <= 25; game++) {
      balls.push({ matchId: 'cleanup-a', seq: game, game });
      balls.push({ matchId: 'cleanup-b', seq: game, game });
    }
    await Ball.insertMany(balls);

    await deleteOldBalls('cleanup-a', 25);
    const left = await Ball.find({ matchId: 'cleanup-a' }).sort({ seq: 1 }).lean();
    expect(left.length).toBe(20);
    expect(left[0].game).toBe(6);
    expect(await Ball.countDocuments({ matchId: 'cleanup-b' })).toBe(25);

    await deleteOldBalls('cleanup-a', 25); // running it again deletes nothing more
    expect(await Ball.countDocuments({ matchId: 'cleanup-a' })).toBe(20);
    await Ball.deleteMany({ matchId: { $in: ['cleanup-a', 'cleanup-b'] } });
  });
});

describe('broken websocket data', () => {
  it('a broken message closes that fan only, the server keeps running', async () => {
    const fan = new WebSocket(`ws://localhost:${port}/ws?matchId=demo`);
    fan.on('error', () => {});
    const closed = new Promise((resolve) => fan.on('close', resolve));
    await new Promise((resolve) => fan.on('open', resolve));
    fan._socket.write(Buffer.from([0xff, 0x80, 0, 0, 0, 0])); // not a valid WebSocket message
    await closed;
    expect((await request(server).get('/api/health')).status).toBe(200);
  });
});

describe('upgrades: stats, moderation, push', () => {
  it('GET /api/stats shows live numbers', async () => {
    const res = await request(server).get('/api/stats');
    expect(res.status).toBe(200);
    expect(res.body.ballsBroadcast).toBeGreaterThan(0);
    expect(res.body.chat.blocked).toBeGreaterThanOrEqual(1);
    expect(typeof res.body.maxFanOutMs).toBe('number');
  });

  it('moderation list is admin only and shows blocked messages', async () => {
    const fan = await request(server).get('/api/matches/demo/moderation').set('Authorization', `Bearer ${fanToken}`);
    expect(fan.status).toBe(403);

    const admin = await request(server)
      .get('/api/matches/demo/moderation')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(admin.status).toBe(200);
    expect(admin.body.blocked[0].text).toContain('chutiya');
  });

  it('gives the push public key and stores a subscription', async () => {
    const key = await request(server).get('/api/push/public-key');
    expect(key.status).toBe(200);
    expect(key.body.publicKey.length).toBeGreaterThan(40);

    const bad = await request(server).post('/api/push/subscribe').send({ subscription: { endpoint: 'nope' } });
    expect(bad.status).toBe(400);

    const ok = await request(server)
      .post('/api/push/subscribe')
      .send({
        matchId: 'demo',
        subscription: { endpoint: 'https://push.example.com/abc', keys: { p256dh: 'x', auth: 'y' } },
      });
    expect(ok.status).toBe(201);

    const off = await request(server).post('/api/push/unsubscribe').send({ endpoint: 'https://push.example.com/abc' });
    expect(off.status).toBe(200);
  });
});
