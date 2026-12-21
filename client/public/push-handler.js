// Runs inside the service worker (in the background, even when the
// website is closed). Shows the wicket notification sent by our server.
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : '' };
  }

  event.waitUntil(
    self.registration.showNotification(data.title || 'Krikbuzz Live', {
      body: data.body || 'Something happened in the match!',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: 'krikbuzz-wicket', // a new wicket replaces the old notification
      data: { url: data.url || '/' },
    })
  );
});

// Tapping the notification opens (or focuses) the app.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window' }).then((windows) => {
      if (windows.length > 0) return windows[0].focus();
      return self.clients.openWindow(event.notification.data.url);
    })
  );
});
