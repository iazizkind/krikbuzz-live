// Simple counters that show how the server is doing (GET /api/stats).
// Useful to prove the app is fast, and to talk about scaling.
const startedAt = Date.now();

export const stats = {
  ballsBroadcast: 0, // balls sent out by the hub on this server
  messagesSent: 0, // WebSocket messages sent (all types)
  lastFanOutMs: 0, // time to send the last ball to every local fan
  maxFanOutMs: 0, // slowest fan-out so far
  replays: 0, // reconnects that asked for missed balls
  ballsReplayed: 0, // missed balls sent during those reconnects
  ai: {
    calls: 0,
    successes: 0,
    failures: 0,
    totalMs: 0, // added up, to work out the average
    rejectedByNumberCheck: 0, // AI answers thrown away by the guardrail
    byModel: {}, // "groq:model-name" -> { ok, failed }
  },
  chat: {
    sent: 0,
    blocked: 0,
    rateLimited: 0,
  },
  pushSent: 0,
};

export function getStats(extra = {}) {
  const ai = stats.ai;
  return {
    uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
    memoryMB: Math.round(process.memoryUsage().rss / 1024 / 1024),
    ballsBroadcast: stats.ballsBroadcast,
    messagesSent: stats.messagesSent,
    lastFanOutMs: stats.lastFanOutMs,
    maxFanOutMs: stats.maxFanOutMs,
    replays: stats.replays,
    ballsReplayed: stats.ballsReplayed,
    ai: {
      calls: ai.calls,
      successes: ai.successes,
      failures: ai.failures,
      averageMs: ai.successes ? Math.round(ai.totalMs / ai.successes) : 0,
      rejectedByNumberCheck: ai.rejectedByNumberCheck,
      byModel: ai.byModel,
    },
    chat: { ...stats.chat },
    pushSent: stats.pushSent,
    ...extra,
  };
}
