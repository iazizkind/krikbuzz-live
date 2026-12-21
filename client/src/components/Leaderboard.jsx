// Prediction leaderboard. Updates live after every over.
export default function Leaderboard({ leaderboard, user }) {
  if (leaderboard === null) {
    return <p className="muted" aria-busy="true">Loading leaderboard…</p>;
  }
  if (leaderboard.length === 0) {
    return <p className="empty">No points yet. Make a prediction and be the first on the board!</p>;
  }

  return (
    <div>
      <h2 className="panel-title">Leaderboard</h2>
      <table className="table">
        <thead>
          <tr>
            <th scope="col">#</th>
            <th scope="col">Fan</th>
            <th scope="col">Correct</th>
            <th scope="col">Points</th>
          </tr>
        </thead>
        <tbody>
          {leaderboard.map((row) => (
            <tr key={row.userId} className={user && user.id === row.userId ? 'me' : ''}>
              <td>{row.rank}</td>
              <td>{row.name}</td>
              <td>
                {row.correct}/{row.predictions}
              </td>
              <td>
                <strong>{row.points}</strong>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
