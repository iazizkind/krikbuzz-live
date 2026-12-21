import { useState } from 'react';
import { useLiveMatch } from './useLiveMatch.js';
import Header from './components/Header.jsx';
import AuthForm from './components/AuthForm.jsx';
import Scoreboard from './components/Scoreboard.jsx';
import BallFeed from './components/BallFeed.jsx';
import Predictions from './components/Predictions.jsx';
import Leaderboard from './components/Leaderboard.jsx';
import Chat from './components/Chat.jsx';
import AskMatch from './components/AskMatch.jsx';
import Scorecard from './components/Scorecard.jsx';
import AdminPanel from './components/AdminPanel.jsx';

const MATCH_ID = 'demo';

// Reads the saved login (if any) from the browser.
function savedUser() {
  try {
    return JSON.parse(localStorage.getItem('user'));
  } catch {
    return null;
  }
}

export default function App() {
  const [user, setUser] = useState(savedUser);
  const [showAuth, setShowAuth] = useState(false);
  const [tab, setTab] = useState('live');
  const live = useLiveMatch(MATCH_ID);

  function handleLogin(data) {
    localStorage.setItem('token', data.token);
    localStorage.setItem('user', JSON.stringify(data.user));
    setUser(data.user);
    setShowAuth(false);
  }

  function handleLogout() {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    setUser(null);
  }

  const tabs = [
    { id: 'live', label: 'Live' },
    { id: 'predict', label: 'Predict' },
    { id: 'chat', label: 'Chat' },
    { id: 'ask', label: 'Ask' },
    { id: 'scorecard', label: 'Scorecard' },
    { id: 'leaders', label: 'Leaders' },
  ];
  if (user && user.role === 'admin') tabs.push({ id: 'admin', label: 'Admin' });

  // Keyboard: left/right arrow keys move between tabs.
  function handleTabKey(event) {
    const index = tabs.findIndex((t) => t.id === tab);
    let next = null;
    if (event.key === 'ArrowRight') next = tabs[(index + 1) % tabs.length];
    if (event.key === 'ArrowLeft') next = tabs[(index - 1 + tabs.length) % tabs.length];
    if (next) {
      setTab(next.id);
      document.getElementById(`tab-${next.id}`).focus();
    }
  }

  const latestBall = live.balls[live.balls.length - 1] || null;

  return (
    <>
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <Header user={user} matchId={MATCH_ID} onLoginClick={() => setShowAuth(true)} onLogout={handleLogout} />

      {showAuth && <AuthForm onDone={handleLogin} onClose={() => setShowAuth(false)} />}

      <main id="main" className="container">
        {/* Screen readers hear wickets, fours and sixes. */}
        <div className="sr-only" aria-live="polite">
          {live.announcement}
        </div>

        <Scoreboard match={live.match} latestBall={latestBall} balls={live.balls} status={live.status} error={live.loadError} />

        <div className="tabs" role="tablist" aria-label="Match sections" onKeyDown={handleTabKey}>
          {tabs.map((t) => (
            <button
              key={t.id}
              id={`tab-${t.id}`}
              role="tab"
              aria-selected={tab === t.id}
              aria-controls="tab-panel"
              tabIndex={tab === t.id ? 0 : -1}
              className={tab === t.id ? 'tab active' : 'tab'}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        <section id="tab-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} className="panel">
          {tab === 'live' && <BallFeed balls={live.balls} loading={!live.match && !live.loadError} />}
          {tab === 'predict' && (
            <Predictions
              matchId={MATCH_ID}
              user={user}
              match={live.match}
              latestBall={latestBall}
              overResult={live.overResult}
              onLoginClick={() => setShowAuth(true)}
            />
          )}
          {tab === 'chat' && (
            <Chat matchId={MATCH_ID} user={user} messages={live.chat} onLoginClick={() => setShowAuth(true)} />
          )}
          {tab === 'ask' && <AskMatch matchId={MATCH_ID} />}
          {tab === 'scorecard' && (
            <Scorecard matchId={MATCH_ID} latestBall={latestBall} summaries={live.summaries} />
          )}
          {tab === 'leaders' && <Leaderboard leaderboard={live.leaderboard} user={user} />}
          {tab === 'admin' && <AdminPanel matchId={MATCH_ID} />}
        </section>
      </main>

      <footer className="footer container">
        Krikbuzz Live · The demo match is simulated
      </footer>
    </>
  );
}
