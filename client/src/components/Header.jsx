import { useEffect, useState } from 'react';
import { pushSupported, isPushOn, turnPushOn, turnPushOff } from '../push.js';

export default function Header({ user, matchId, onLoginClick, onLogout }) {
  const [alertsOn, setAlertsOn] = useState(false);
  const [busy, setBusy] = useState(false);

  // Check once whether wicket alerts are already on in this browser.
  useEffect(() => {
    isPushOn().then(setAlertsOn).catch(() => {});
  }, []);

  // Bonus: real push notifications when a wicket falls, even if the app is closed.
  async function toggleAlerts() {
    setBusy(true);
    try {
      if (alertsOn) {
        await turnPushOff();
        setAlertsOn(false);
      } else {
        await turnPushOn(matchId);
        setAlertsOn(true);
      }
    } catch (err) {
      alert(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <header className="header">
      <div className="container header-inner">
        <h1 className="logo">
          <img src="/icon.svg" alt="" width="28" height="28" />
          Krikbuzz <span>Live</span>
        </h1>
        <div className="header-actions">
          {pushSupported() && (
            <button
              className="btn btn-ghost"
              onClick={toggleAlerts}
              disabled={busy}
              aria-pressed={alertsOn}
              aria-label={alertsOn ? 'Turn off wicket alerts' : 'Turn on wicket alerts'}
              title="Get a notification on your phone when a wicket falls, even when the app is closed"
            >
              {alertsOn ? '🔔' : '🔕'}
              <span className="hide-on-phone">{alertsOn ? ' Alerts on' : ' Wicket alerts'}</span>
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
