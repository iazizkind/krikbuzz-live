// Only ONE server may run the ball simulator, even if we run 2 servers (G1).
// With Redis, the servers agree on a "leader" using a key that expires.
// Without Redis there is only one server, so it is always the leader.
import crypto from 'node:crypto';
import { getRedis } from './pubsub.js';

const KEY = 'krikbuzz-leader';
const MY_ID = crypto.randomUUID();
let leader = false;

export function isLeader() {
  return leader;
}

// Try to become (or stay) the leader. Called every 5 seconds.
export async function checkLeadership() {
  const redis = getRedis();
  if (!redis) {
    leader = true;
    return leader;
  }
  // "NX" = only set if nobody holds it. "PX 15000" = expires in 15 s,
  // so if the leader crashes another server takes over.
  const gotIt = await redis.set(KEY, MY_ID, 'PX', 15000, 'NX');
  if (gotIt) {
    leader = true;
  } else if ((await redis.get(KEY)) === MY_ID) {
    await redis.pexpire(KEY, 15000); // still us: extend
    leader = true;
  } else {
    leader = false;
  }
  return leader;
}
