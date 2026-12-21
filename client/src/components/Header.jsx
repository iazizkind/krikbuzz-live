import { useState } from 'react';

export default function Header({ user, onLoginClick, onLogout }) {
  const [alertsOn, setAlertsOn] = useState('Notification' in window && Notification.permission === 'granted');

  // Bonus: ask permission to show a notification when a wicket falls.
  async function enableAlerts() {
    if (!('Notification' in window)) {
      alert('This browser does not support notifications.');
      return;
    }
    const permission = await Notification.requestPermission();
    setAlertsOn(permission === 'granted');
  }

  return (
    <header className="header">
      <div className="container header-inner">
        <h1 className="logo">
          <img src="/icon.svg" alt="" width="28" height="28" />
          Krikbuzz <span>Live</span>
        </h1>
        <div className="header-actions">
          {!alertsOn && (
            <button
              className="btn btn-ghost"
              onClick={enableAlerts}
              title="Get a notification when a wicket falls"
              aria-label="Turn on wicket alerts"
            >
              🔔<span className="hide-on-phone"> Wicket alerts</span>
            </button>
          )}
          {user ? (
            <>
              <span className="user-name">
                {user.name}
                {user.role === 'admin' && <span className="badge">admin</span>}
              </span>
              <button className="btn btn-ghost" onClick={onLogout}>
                Log out
              </button>
            </>
          ) : (
            <button className="btn" onClick={onLoginClick}>
              Log in
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
