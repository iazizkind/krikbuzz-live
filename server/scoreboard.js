// Cricket maths. These are "pure" functions: same input -> same output,
// no database, no network. That makes them easy to test.

// 27 legal balls -> "4.3" (4 complete overs and 3 balls).
// Only LEGAL balls count. Wides and no-balls do not.
export function oversText(legalBalls) {
  return Math.floor(legalBalls / 6) + '.' + (legalBalls % 6);
}

// Runs per over. 45 runs in 27 balls (4.5 overs) -> 10.00
export function runRate(runs, legalBalls) {
  if (legalBalls === 0) return 0;
  return Math.round((runs / (legalBalls / 6)) * 100) / 100;
}

// A fresh, empty innings for one team.
export function emptyInnings(team) {
  return {
    team,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    extras: 0,
    fours: 0,
    sixes: 0,
    batters: {}, // name -> { runs, balls, fours, sixes, out }
    bowlers: {}, // name -> { balls, runs, wickets }
  };
}

// Adds one ball to the innings totals. This is the ONLY place where the
// score is calculated, so the simulator, the API and the tests all agree.
export function applyBall(innings, ball) {
  innings.runs += ball.runs + ball.extras;
  innings.extras += ball.extras;
  if (ball.isLegal) innings.legalBalls += 1;
  if (ball.isWicket) innings.wickets += 1;
  if (ball.runs === 4) innings.fours += 1;
  if (ball.runs === 6) innings.sixes += 1;

  // Batter stats (a wide does not count as a ball faced)
  if (!innings.batters[ball.batter]) {
    innings.batters[ball.batter] = { runs: 0, balls: 0, fours: 0, sixes: 0, out: false };
  }
  const batter = innings.batters[ball.batter];
  batter.runs += ball.runs;
  if (ball.extraType !== 'wide') batter.balls += 1;
  if (ball.runs === 4) batter.fours += 1;
  if (ball.runs === 6) batter.sixes += 1;
  if (ball.isWicket) batter.out = true;

  // Bowler stats
  if (!innings.bowlers[ball.bowler]) {
    innings.bowlers[ball.bowler] = { balls: 0, runs: 0, wickets: 0 };
  }
  const bowler = innings.bowlers[ball.bowler];
  bowler.runs += ball.runs + ball.extras;
  if (ball.isLegal) bowler.balls += 1;
  if (ball.isWicket) bowler.wickets += 1;

  return innings;
}

// Builds a full scorecard from a list of balls of ONE game.
// Returns easy-to-display lists (sorted) instead of objects.
export function buildScorecard(balls) {
  const inningsList = [];

  for (const ball of balls) {
    let innings = inningsList[ball.innings - 1];
    if (!innings) {
      innings = emptyInnings(ball.battingTeam);
      inningsList[ball.innings - 1] = innings;
    }
    applyBall(innings, ball);
  }

  return inningsList.map((inn, index) => ({
    innings: index + 1,
    team: inn.team,
    runs: inn.runs,
    wickets: inn.wickets,
    overs: oversText(inn.legalBalls),
    legalBalls: inn.legalBalls,
    runRate: runRate(inn.runs, inn.legalBalls),
    extras: inn.extras,
    fours: inn.fours,
    sixes: inn.sixes,
    batters: Object.entries(inn.batters).map(([name, b]) => ({
      name,
      runs: b.runs,
      balls: b.balls,
      fours: b.fours,
      sixes: b.sixes,
      out: b.out,
      strikeRate: b.balls ? Math.round((b.runs / b.balls) * 10000) / 100 : 0,
    })),
    bowlers: Object.entries(inn.bowlers).map(([name, b]) => ({
      name,
      overs: oversText(b.balls),
      runs: b.runs,
      wickets: b.wickets,
      economy: runRate(b.runs, b.balls),
    })),
  }));
}

// ---------- Prediction helpers ----------

// Which bucket do these runs fall into?
export function bucketFor(runs) {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

const BUCKETS = ['0-5', '6-10', '11+'];

// 10 points for the right bucket, 3 for the bucket right next to it, else 0.
export function pointsFor(predictedBucket, actualRuns) {
  const actual = BUCKETS.indexOf(bucketFor(actualRuns));
  const predicted = BUCKETS.indexOf(predictedBucket);
  const distance = Math.abs(actual - predicted);
  if (distance === 0) return 10;
  if (distance === 1) return 3;
  return 0;
}

export const VALID_BUCKETS = BUCKETS;
