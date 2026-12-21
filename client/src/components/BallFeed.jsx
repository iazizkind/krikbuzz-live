import { BallChip } from './Scoreboard.jsx';

// Ball-by-ball commentary, newest first.
export default function BallFeed({ balls, loading }) {
  if (loading) {
    return (
      <div aria-busy="true">
        <div className="skeleton skeleton-line" />
        <div className="skeleton skeleton-line" />
        <div className="skeleton skeleton-line" />
      </div>
    );
  }

  if (balls.length === 0) {
    return <p className="empty">No balls yet. The next delivery is coming up…</p>;
  }

  const newestFirst = [...balls].reverse();

  return (
    <ol className="feed" aria-label="Ball by ball commentary">
      {newestFirst.map((ball) => (
        <li key={ball.seq} className={ball.isWicket ? 'feed-item wicket' : 'feed-item'}>
          <div className="feed-left">
            <span className="feed-over">
              {ball.over}.{ball.ballInOver}
            </span>
            <BallChip ball={ball} />
          </div>
          <div className="feed-text">
            <p>{ball.commentary}</p>
            <p className="muted small">
              {ball.score.runs}/{ball.score.wickets}
              {ball.commentarySource === 'ai' && <span className="ai-tag">AI</span>}
              {ball.overEnd && <span className="tag">End of over</span>}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}
