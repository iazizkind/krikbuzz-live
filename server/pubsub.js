// Publish / subscribe for live events (new ball, chat message, ...).
//
// With ONE server: publish() simply calls the handler directly.
// With TWO or more servers (G1): every event goes through Redis, and every
// server receives it and sends it to its own connected fans.
import Redis from 'ioredis';
import config from './config.js';

const CHANNEL = 'krikbuzz-events';

let handler = null; // function that receives every event
let publisher = null; // Redis connection used to send
let subscriber = null; // Redis connection used to listen

export function usingRedis() {
  return Boolean(publisher);
}

export function getRedis() {
  return publisher;
}

// Called once at startup with the function that should receive events.
export async function startPubSub(onEvent) {
  handler = onEvent;

  if (!config.redisUrl) {
    console.log('Pub/sub: single server mode (no REDIS_URL)');
    return;
  }

  publisher = new Redis(config.redisUrl);
  subscriber = new Redis(config.redisUrl);
  await subscriber.subscribe(CHANNEL);
  subscriber.on('message', (channel, text) => {
    if (handler) handler(JSON.parse(text));
  });
  console.log('Pub/sub: using Redis, ready for multiple servers');
}

// Send an event to every server (and so to every connected fan).
// event = { matchId, message } or { control: {...} }
export function publish(event) {
  if (publisher) {
    publisher.publish(CHANNEL, JSON.stringify(event));
  } else if (handler) {
    handler(event);
  }
}

export async function stopPubSub() {
  if (publisher) await publisher.quit();
  if (subscriber) await subscriber.quit();
  publisher = null;
  subscriber = null;
  handler = null;
}
