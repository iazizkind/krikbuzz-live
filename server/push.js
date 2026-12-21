// Real push notifications for wickets (bonus feature).
//
// How it works:
//   1. The server has a key pair (VAPID keys). We create it once and keep it
//      in MongoDB, so it stays the same after a restart.
//   2. The browser asks the fan for permission, then "subscribes" using our
//      public key. It sends us the subscription (an address + keys).
//   3. When a wicket falls, we send a message to every subscription.
//      The phone shows it even if the website is closed.
import { generateVAPIDKeys, setVapidDetails, sendNotification } from 'web-push';
import { PushSubscription, Setting } from './models.js';
import { stats } from './stats.js';

let publicKey = null;

// Load the keys from MongoDB, or create them the first time.
export async function setupPush() {
  let saved = await Setting.findById('vapid').lean();
  if (!saved) {
    const keys = generateVAPIDKeys();
    await Setting.create({ _id: 'vapid', value: keys });
    saved = { value: keys };
    console.log('Created new push notification keys');
  }
  publicKey = saved.value.publicKey;
  setVapidDetails('mailto:admin@krikbuzz.test', saved.value.publicKey, saved.value.privateKey);
}

export function getPublicKey() {
  return publicKey;
}

// Save a browser's subscription (or update it if we already have it).
export async function saveSubscription(matchId, subscription) {
  await PushSubscription.updateOne(
    { endpoint: subscription.endpoint },
    { matchId, endpoint: subscription.endpoint, keys: subscription.keys },
    { upsert: true }
  );
}

export async function removeSubscription(endpoint) {
  await PushSubscription.deleteOne({ endpoint });
}

// Called by the simulator when a wicket falls.
export async function sendWicketPush(ball) {
  if (!publicKey) return;
  const subscriptions = await PushSubscription.find({ matchId: ball.matchId }).lean();
  if (subscriptions.length === 0) return;

  const payload = JSON.stringify({
    title: `WICKET! ${ball.batter} is out`,
    body: `${ball.battingTeam} ${ball.score.runs}/${ball.score.wickets} (${ball.score.overs} ov). ${ball.commentary}`,
    url: '/',
  });

  // Send to everyone at the same time and wait for all of them to finish.
  const results = await Promise.allSettled(
    subscriptions.map((sub) => sendNotification(sub, payload, { TTL: 60 }))
  );

  for (let i = 0; i < results.length; i++) {
    const result = results[i];
    if (result.status === 'fulfilled') {
      stats.pushSent += 1;
    } else if (result.reason.statusCode === 404 || result.reason.statusCode === 410) {
      // The fan turned alerts off or uninstalled: forget this subscription.
      await removeSubscription(subscriptions[i].endpoint);
    }
  }
}
