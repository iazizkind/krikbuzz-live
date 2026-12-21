// The big score card at the top: score, overs, run rate, target, this over.
export default function Scoreboard({ match, latestBall, balls, status, error }) {
  if (error && !match) {
    return (
      <div className="card scoreboard" role="alert">
        <p className="error">Could not load the match: {error}</p>
        <p className="muted">We will keep trying to reconnect…</p>
      </div>
    );
  }

  if (!match) {
    return (
      <div className="card scoreboard" aria-busy="true">
        <div className="skeleton skeleton-title" />
        <div className="skeleton skeleton-line" />
        <p className="sr-only">Loading match…</p>
      </div>
    );
  }

  if (!latestBall) {
    return (
      <div className="card scoreboard">
        <h2 className="match-title">{match.title}</h2>
        <p className="muted">The first ball is about to be bowled…</p>
        <StatusPill status={status} />
      </div>
    );
  }

  const { score } = latestBall;
  // Balls of the current over (for the "This over" row).
  const thisOver = balls.filter(
    (b) => b.innings === latestBall.innings && b.over === latestBall.over
  );

  let chaseText = null;
  if (latestBall.target && !latestBall.matchEnd) {
    const legalBalls = Number(score.overs.split('.')[0]) * 6 + Number(score.overs.split('.')[1]);
    const ballsLeft = match.oversPerInnings * 6 - legalBalls;
    const runsNeeded = latestBall.target - score.runs;
    chaseText = `Need ${runsNeeded} from ${ballsLeft} balls · Target ${latestBall.target}`;
  }

  return (
    <div className="card scoreboard">
      <div className="scoreboard-top">
        <h2 className="match-title">{match.title}</h2>
        <StatusPill status={status} />
      </div>

      <p className="muted small">
        Game {latestBall.game} · Innings {latestBall.innings} · {match.oversPerInnings} overs a side
      </p>

      <div className="score-line">
        <span className="team">{latestBall.battingTeam}</span>
        <span className="score" aria-label={`${score.runs} runs for ${score.wickets} wickets`}>
          {score.runs}/{score.wickets}
        </span>
        <span className="overs">({score.overs} ov)</span>
      </div>

      <p className="score-meta">
        Run rate <strong>{score.runRate.toFixed(2)}</strong>
        {chaseText && <span className="chase"> · {chaseText}</span>}
      </p>

      {latestBall.matchEnd && <p className="result">🏆 {latestBall.result}</p>}
      {latestBall.inningsEnd && !latestBall.matchEnd && (
        <p className="result">Innings break · Target {score.runs + 1}</p>
      )}

      <p className="small">
        🏏 {latestBall.batter} · 🎯 {latestBall.bowler}
      </p>

      <div className="this-over" aria-label="This over">
        <span className="muted small">This over:</span>
        {thisOver.map((b) => (
          <BallChip key={b.seq} ball={b} />
        ))}
      </div>
    </div>
  );
}

function StatusPill({ status }) {
  if (status === 'live') return <span className="pill pill-live">● LIVE</span>;
  if (status === 'reconnecting') return <span className="pill pill-warn">Reconnecting…</span>;
  return <span className="pill">Connecting…</span>;
}

// A small round chip: "4", "6", "W", "wd", "•" ...
export function BallChip({ ball }) {
  let text = String(ball.runs);
  let kind = 'chip';
  if (ball.isWicket) {
    text = 'W';
    kind = 'chip chip-wicket';
  } else if (ball.extraType === 'wide') {
    text = 'wd';
    kind = 'chip chip-extra';
  } else if (ball.extraType === 'noball') {
    text = 'nb';
    kind = 'chip chip-extra';
  } else if (ball.runs === 4 || ball.runs === 6) {
    kind = 'chip chip-boundary';
  } else if (ball.runs === 0) {
    text = '•';
  }
  return <span className={kind}>{text}</span>;
}
