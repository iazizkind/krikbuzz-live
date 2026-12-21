import { useState } from 'react';
import { api } from '../api.js';

// Only shown to admins. The server ALSO checks the role (403 for fans).
export default function AdminPanel({ matchId }) {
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
    <div>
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
    </div>
  );
}
