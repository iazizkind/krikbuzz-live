// The WebSocket hub. Every fan watching a match keeps one WebSocket open.
// URL: /ws?matchId=demo&since=42
//
// HOW RECONNECT REPLAY WORKS (no ball is ever missed or sent twice):
//   1. A fan connects and says "the last ball I saw was seq 42" (since=42).
//   2. We add the fan to the match room straight away, but mark them as
//      "catching up". Live balls that arrive now are put in their queue.
//   3. We load every ball with seq > 42 from MongoDB and send them in order.
//   4. Then we send the queued live balls, skipping any we already sent.
//   5. The fan is now "live" and gets every new ball directly.
import { WebSocketServer } from 'ws';
import { Ball } from './models.js';
import { stats } from './stats.js';

// matchId -> Set of connected sockets
const rooms = new Map();
let wss = null;

export function startHub(httpServer) {
  wss = new WebSocketServer({ server: httpServer, path: '/ws' });

  wss.on('connection', (socket, req) => {
    // A fan sent broken data or lost the connection badly. Without this
    // handler, one bad message would crash the whole server.
    socket.on('error', (err) => console.error('WebSocket error:', err.message));

    handleConnection(socket, req).catch((err) => {
      console.error('WebSocket connection error:', err.message);
      socket.close(1011, 'Server error');
    });
  });

  // Every 30 seconds, close connections that stopped answering (dead phones).
  const pingTimer = setInterval(() => {
    for (const socket of wss.clients) {
      if (socket.isAlive === false) {
        socket.terminate();
        continue;
      }
      socket.isAlive = false;
      socket.ping();
    }
  }, 30000);
  wss.on('close', () => clearInterval(pingTimer));
}

async function handleConnection(socket, req) {
  const url = new URL(req.url, 'http://localhost');
  const matchId = url.searchParams.get('matchId') || 'demo';
  const sinceText = url.searchParams.get('since');

  socket.isAlive = true;
  socket.on('pong', () => {
    socket.isAlive = true;
  });

  socket.matchId = matchId;
  socket.catchingUp = true;
  socket.queue = []; // live messages that arrive while we replay
  socket.lastSentSeq = 0;

  // Join the room first, so no live ball can slip through the gap.
  if (!rooms.has(matchId)) rooms.set(matchId, new Set());
  rooms.get(matchId).add(socket);

  socket.on('close', () => {
    const room = rooms.get(matchId);
    if (room) room.delete(socket);
  });

  // Replay every missed ball, in order (only if the client sent "since").
  if (sinceText !== null) {
    const since = Number(sinceText) || 0;
    socket.lastSentSeq = since;
    // If the client remembers a seq bigger than anything we have (e.g. the
    // database was reset), start from our latest ball instead.
    const latest = await Ball.findOne({ matchId }).sort({ seq: -1 }).lean();
    const latestSeq = latest ? latest.seq : 0;
    if (since > latestSeq) socket.lastSentSeq = latestSeq;
    const missedBalls = await Ball.find({ matchId, seq: { $gt: since } })
      .sort({ seq: 1 })
      .lean();
    for (const ball of missedBalls) {
      sendBall(socket, ball);
    }
    stats.replays += 1;
    stats.ballsReplayed += missedBalls.length;
  }

  // Now send whatever arrived live while we were replaying.
  socket.catchingUp = false;
  for (const message of socket.queue) {
    sendToSocket(socket, message);
  }
  socket.queue = [];
  sendJson(socket, { type: 'hello', matchId, lastSeq: socket.lastSentSeq });
}

function sendBall(socket, ball) {
  const { _id, __v, ...fields } = ball;
  sendToSocket(socket, { type: 'ball', ...fields });
}

// Sends one message to one socket. Ball messages are never sent twice and
// never go backwards.
function sendToSocket(socket, message) {
  if (message.type === 'ball') {
    if (message.seq <= socket.lastSentSeq) return; // already sent
    socket.lastSentSeq = message.seq;
  }
  sendJson(socket, message);
}

function sendJson(socket, message) {
  if (socket.readyState === socket.OPEN) {
    socket.send(JSON.stringify(message));
    stats.messagesSent += 1;
  }
}

// Sends a message to every fan of a match who is connected to THIS server.
// (With Redis, each server calls this for its own fans.)
export function broadcastLocal(matchId, message) {
  const room = rooms.get(matchId);
  if (!room) return;
  const started = Date.now();
  for (const socket of room) {
    if (socket.catchingUp) {
      socket.queue.push(message);
    } else {
      sendToSocket(socket, message);
    }
  }
  // Measure how long it took to send a ball to every fan on this server.
  if (message.type === 'ball') {
    stats.ballsBroadcast += 1;
    stats.lastFanOutMs = Date.now() - started;
    stats.maxFanOutMs = Math.max(stats.maxFanOutMs, stats.lastFanOutMs);
  }
}

export function countAllViewers() {
  let total = 0;
  for (const room of rooms.values()) total += room.size;
  return total;
}

export function countViewers(matchId) {
  const room = rooms.get(matchId);
  return room ? room.size : 0;
}

export function stopHub() {
  if (wss) {
    for (const socket of wss.clients) socket.terminate();
    wss.close();
    wss = null;
  }
  rooms.clear();
}
