import { useEffect, useState } from 'react';
import { api, overName } from '../api.js';

const BUCKETS = ['0-5', '6-10', '11+'];

// Which over can fans predict right now? (Same rule as the server:
// an over is locked once its first ball has been bowled.)
function findOpenOver(latestBall, oversPerInnings) {
  if (!latestBall) return { innings: 1, over: 0 };
  if (latestBall.matchEnd) return null; // wait for the next game
  if (latestBall.inningsEnd) return { innings: 2, over: 0 };
  const next = latestBall.over + 1;
  if (next < oversPerInnings) return { innings: latestBall.innings, over: next };
  if (latestBall.innings === 1) return { innings: 2, over: 0 };
  return null; // last over of the match is being bowled
}

export default function Predictions({ matchId, user, match, latestBall, overResult, onLoginClick }) {
  const [mine, setMine] = useState([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  // Load my predictions when I log in and after each over is scored.
  useEffect(() => {
    if (!user) return;
    setLoading(true);
    api(`/api/matches/${matchId}/predictions/me`)
      .then((data) => setMine(data.predictions))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [user, matchId, overResult]);

  if (!user) {
    return (
      <div className="empty">
        <p>Predict how many runs the next over will score and climb the leaderboard!</p>
        <button className="btn" onClick={onLoginClick}>
          Log in to predict
        </button>
      </div>
    );
  }

  const open = match ? findOpenOver(latestBall, match.oversPerInnings) : null;
  const alreadyPicked = open && mine.find((p) => p.innings === open.innings && p.over === open.over);

  async function predict(bucket) {
    setError('');
    setMessage('');
    try {
      const data = await api(`/api/matches/${matchId}/predictions`, {
        method: 'POST',
        body: { innings: open.innings, over: open.over, bucket },
      });
      setMine([data.prediction, ...mine]);
      setMessage(`Locked in: ${bucket} runs in ${overName(open.over)}. Good luck!`);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div>
      <h2 className="panel-title">Predict the next over</h2>
      <p className="muted small">10 points for the right range, 3 points if you are one range away.</p>

      {overResult && (
        <p className="info">
          {overName(overResult.over)} (innings {overResult.innings}) went for <strong>{overResult.runs} runs</strong> → {overResult.bucket}
        </p>
      )}

      {!open && <p className="empty">Predictions open again when the next game starts.</p>}

      {open && (
        <div className="predict-box">
          <p>
            How many runs in <strong>{overName(open.over)}</strong> of innings {open.innings}?
          </p>
          {alreadyPicked ? (
            <p className="success">✓ You picked {alreadyPicked.bucket}. Locked when the over starts.</p>
          ) : (
            <div className="bucket-buttons" role="group" aria-label="Runs range">
              {BUCKETS.map((bucket) => (
                <button key={bucket} className="btn btn-bucket" onClick={() => predict(bucket)}>
                  {bucket}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {message && <p className="success" role="status">{message}</p>}
      {error && <p className="error" role="alert">{error}</p>}

      <h3 className="sub-title">My predictions (this game)</h3>
      {loading && mine.length === 0 && <p className="muted">Loading…</p>}
      {!loading && mine.length === 0 && <p className="empty">You haven't predicted any overs yet.</p>}
      <ul className="list">
        {mine.map((p) => (
          <li key={p._id} className="list-row">
            <span>
              Inn {p.innings} · {overName(p.over)}
            </span>
            <span>{p.bucket}</span>
            <span className={p.scored ? (p.points > 0 ? 'success' : 'muted') : 'muted'}>
              {p.scored ? `${p.actualRuns} runs · +${p.points}` : 'waiting…'}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
