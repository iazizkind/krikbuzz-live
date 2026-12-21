// Turns wicket push notifications on and off in the browser.
import { api } from './api.js';

export function pushSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

// The server's public key comes as text; the browser needs it as bytes.
function keyToBytes(base64) {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const text = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return bytes;
}

// Is this browser already subscribed?
export async function isPushOn() {
  if (!pushSupported()) return false;
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration) return false;
  return Boolean(await registration.pushManager.getSubscription());
}

export async function turnPushOn(matchId) {
  if (!pushSupported()) throw new Error('This browser does not support push notifications.');

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Notifications are blocked. Allow them in your browser settings.');

  // The service worker only exists in the built app (npm run build / live site).
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration) throw new Error('Wicket alerts work on the live site (the service worker is not running here).');
  await navigator.serviceWorker.ready;

  const { publicKey } = await api('/api/push/public-key');
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: keyToBytes(publicKey),
  });
  await api('/api/push/subscribe', { method: 'POST', body: { matchId, subscription: subscription.toJSON() } });
}

export async function turnPushOff() {
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = registration && (await registration.pushManager.getSubscription());
  if (!subscription) return;
  await api('/api/push/unsubscribe', { method: 'POST', body: { endpoint: subscription.endpoint } });
  await subscription.unsubscribe();
}
