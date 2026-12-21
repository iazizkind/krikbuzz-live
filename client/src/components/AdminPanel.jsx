import { useEffect, useState } from 'react';
import { api } from '../api.js';

// Only shown to admins. The server ALSO checks the role (403 for fans).
export default function AdminPanel({ matchId }) {
  return (
    <div>
      <SimulatorControls matchId={matchId} />
      <ServerStats />
      <Moderation matchId={matchId} />
    </div>
  );
}

// ---------- Simulator buttons ----------
function SimulatorControls({ matchId }) {
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [speed, setSpeed] = useState(2500);

  async function send(body) {
    setMessage('');
    setError('');
    try {
      await api(`/api/matches/${matchId}/simulate`, { method: 'POST', body });
      setMessage(`Done: ${body.action}`);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <section>
      <h2 className="panel-title">Admin · Simulator</h2>
      <div className="admin-actions">
        <button className="btn" onClick={() => send({ action: 'ball' })}>
          Bowl a ball now
        </button>
        <button className="btn btn-danger" onClick={() => send({ action: 'restart' })}>
          Restart match (new game)
        </button>
      </div>

      <label className="form">
        Ball speed: one ball every {speed} ms
        <input
          type="range"
          min="500"
          max="3000"
          step="250"
          value={speed}
          onChange={(e) => setSpeed(Number(e.target.value))}
        />
      </label>
      <button className="btn btn-ghost" onClick={() => send({ action: 'speed', speedMs: speed })}>
        Apply speed
      </button>

      {message && <p className="success" role="status">{message}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}

// ---------- Live server numbers (GET /api/stats), refreshed every 5 s ----------
function ServerStats() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    function load() {
      api('/api/stats')
        .then((d) => {
          setData(d);
          setError('');
        })
        .catch((err) => setError(err.message));
    }
    load();
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, []);

  if (error && !data) return <p className="error">Could not load stats: {error}</p>;
  if (!data) return <p className="muted">Loading stats…</p>;

  const tiles = [
    ['Fans connected', data.connectedFans],
    ['Balls sent live', data.ballsBroadcast],
    ['Last fan-out', `${data.lastFanOutMs} ms`],
    ['Slowest fan-out', `${data.maxFanOutMs} ms`],
    ['Reconnect replays', `${data.replays} (${data.ballsReplayed} balls)`],
    ['AI calls OK / failed', `${data.ai.successes} / ${data.ai.failures}`],
    ['AI average time', `${data.ai.averageMs} ms`],
    ['AI answers rejected by number check', data.ai.rejectedByNumberCheck],
    ['Chat sent / blocked / rate-limited', `${data.chat.sent} / ${data.chat.blocked} / ${data.chat.rateLimited}`],
    ['Wicket pushes sent', data.pushSent],
    ['Memory', `${data.memoryMB} MB`],
    ['Uptime', `${Math.floor(data.uptimeSeconds / 60)} min`],
  ];

  return (
    <section>
      <h3 className="sub-title">Live server stats</h3>
      <div className="stat-grid">
        {tiles.map(([label, value]) => (
          <div key={label} className="stat-tile">
            <span className="stat-value">{value}</span>
            <span className="stat-label">{label}</span>
          </div>
        ))}
      </div>

      <h3 className="sub-title">AI calls by model</h3>
      {Object.keys(data.ai.byModel).length === 0 && <p className="muted small">No AI calls yet.</p>}
      <ul className="list">
        {Object.entries(data.ai.byModel).map(([name, counts]) => (
          <li key={name} className="list-row">
            <span>{name}</span>
            <span>
              <span className="success">{counts.ok} ok</span> · <span className="muted">{counts.failed} failed</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---------- Blocked chat messages ----------
function Moderation({ matchId }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  function load() {
    api(`/api/matches/${matchId}/moderation`)
      .then((d) => {
        setData(d);
        setError('');
      })
      .catch((err) => setError(err.message));
  }

  useEffect(load, [matchId]);

  return (
    <section>
      <h3 className="sub-title">
        Chat moderation{' '}
        <button className="link-button small" onClick={load}>
          Refresh
        </button>
      </h3>
      {error && <p className="error">{error}</p>}
      {!data && !error && <p className="muted">Loading…</p>}
      {data && (
        <>
          <p className="muted small">
            {data.blockedCount} of {data.totalMessages} messages blocked
          </p>
          {data.blocked.length === 0 && <p className="empty">No blocked messages. The chat is friendly! 🎉</p>}
          <ul className="list">
            {data.blocked.map((m) => (
              <li key={m.id} className="list-row moderation-row">
                <span>
                  <strong>{m.userName}</strong>: <span className="blocked-text">{m.text}</span>
                </span>
                <span className="tag">{m.reason}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
