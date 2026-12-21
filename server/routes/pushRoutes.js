// Push notification routes (bonus: wicket alerts even when the app is closed).
//   GET  /api/push/public-key
//   POST /api/push/subscribe    { matchId, subscription }
//   POST /api/push/unsubscribe  { endpoint }
import express from 'express';
import { getPublicKey, saveSubscription, removeSubscription } from '../push.js';

const router = express.Router();

router.get('/public-key', (req, res) => {
  const publicKey = getPublicKey();
  if (!publicKey) return res.status(503).json({ error: 'Push notifications are not ready' });
  res.json({ publicKey });
});

router.post('/subscribe', async (req, res) => {
  const subscription = req.body?.subscription;
  const matchId = req.body?.matchId || 'demo';
  const valid =
    subscription &&
    typeof subscription.endpoint === 'string' &&
    subscription.endpoint.startsWith('https://') &&
    subscription.keys &&
    typeof subscription.keys.p256dh === 'string' &&
    typeof subscription.keys.auth === 'string';
  if (!valid) {
    return res.status(400).json({ error: 'Invalid push subscription' });
  }
  await saveSubscription(matchId, subscription);
  res.status(201).json({ ok: true });
});

router.post('/unsubscribe', async (req, res) => {
  const endpoint = req.body?.endpoint;
  if (typeof endpoint !== 'string') return res.status(400).json({ error: 'endpoint is required' });
  await removeSubscription(endpoint);
  res.json({ ok: true });
});

export default router;
