import { useEffect, useState } from 'react';
import { api } from '../api.js';

// Full batting and bowling card, plus AI innings summaries.
// It reloads at the end of every over. If offline, the app's service worker
// gives back the last saved copy (PWA bonus).
export default function Scorecard({ matchId, latestBall, summaries }) {
  const [card, setCard] = useState(null);
  const [error, setError] = useState('');

  // A number that changes once per over, so we reload once per over.
  const overKey = latestBall ? `${latestBall.game}-${latestBall.innings}-${latestBall.over}` : 'none';

  useEffect(() => {
    api(`/api/matches/${matchId}/scorecard`)
      .then((data) => {
        setCard(data);
        setError('');
      })
      .catch((err) => setError(err.message));
  }, [matchId, overKey]);

  if (error && !card) return <p className="error" role="alert">Could not load the scorecard: {error}</p>;
  if (!card) return <p className="muted" aria-busy="true">Loading scorecard…</p>;
  if (card.innings.length === 0) return <p className="empty">The scorecard will appear after the first ball.</p>;

  return (
    <div>
      <h2 className="panel-title">Scorecard · Game {card.game}</h2>
      {!navigator.onLine && <p className="info">You are offline. Showing the last saved scorecard.</p>}
      {card.result && <p className="result">🏆 {card.result}</p>}

      {card.innings.map((inn) => (
        <div key={inn.innings} className="innings-card">
          <h3 className="sub-title">
            {inn.team}: {inn.runs}/{inn.wickets} ({inn.overs} ov) · RR {inn.runRate.toFixed(2)}
          </h3>

          <div className="table-wrap">
            <table className="table">
              <caption className="sr-only">Batting, innings {inn.innings}</caption>
              <thead>
                <tr>
                  <th scope="col">Batter</th>
                  <th scope="col">R</th>
                  <th scope="col">B</th>
                  <th scope="col">4s</th>
                  <th scope="col">6s</th>
                  <th scope="col">SR</th>
                </tr>
              </thead>
              <tbody>
                {inn.batters.map((b) => (
                  <tr key={b.name}>
                    <td>
                      {b.name} {!b.out && <span className="muted">*</span>}
                    </td>
                    <td>
                      <strong>{b.runs}</strong>
                    </td>
                    <td>{b.balls}</td>
                    <td>{b.fours}</td>
                    <td>{b.sixes}</td>
                    <td>{b.strikeRate.toFixed(1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small">Extras: {inn.extras}</p>

          <div className="table-wrap">
            <table className="table">
              <caption className="sr-only">Bowling, innings {inn.innings}</caption>
              <thead>
                <tr>
                  <th scope="col">Bowler</th>
                  <th scope="col">O</th>
                  <th scope="col">R</th>
                  <th scope="col">W</th>
                  <th scope="col">Econ</th>
                </tr>
              </thead>
              <tbody>
                {inn.bowlers.map((b) => (
                  <tr key={b.name}>
                    <td>{b.name}</td>
                    <td>{b.overs}</td>
                    <td>{b.runs}</td>
                    <td>
                      <strong>{b.wickets}</strong>
                    </td>
                    <td>{b.economy.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}

      <h3 className="sub-title">Innings summaries</h3>
      {summaries.length === 0 && <p className="empty">An AI summary appears here when an innings ends.</p>}
      {summaries.map((s, index) => (
        <div key={index} className="summary">
          <p>
            <strong>
              Game {s.game}, innings {s.innings} · {s.team}
            </strong>
            {s.source === 'ai' && <span className="ai-tag">AI</span>}
          </p>
          <p>{s.summary}</p>
          <ul>
            {s.highlights.map((h, i) => (
              <li key={i}>{h}</li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
