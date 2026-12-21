// Prediction rules: which over is open, scoring after an over, leaderboard.
import config from './config.js';
import { Ball, Prediction } from './models.js';
import { bucketFor, pointsFor } from './scoreboard.js';
import { publish } from './pubsub.js';

// Works out which overs fans may still predict, from the latest ball.
// An over is LOCKED as soon as its first ball is bowled.
export async function getOpenOver(matchId) {
  const lastBall = await Ball.findOne({ matchId }).sort({ seq: -1 }).lean();

  if (!lastBall) {
    return { game: 1, innings: 1, over: 0 }; // nothing bowled yet
  }
  if (lastBall.matchEnd) {
    return { game: lastBall.game + 1, innings: 1, over: 0 }; // next game
  }
  if (lastBall.inningsEnd) {
    return { game: lastBall.game, innings: 2, over: 0 }; // 2nd innings next
  }
  // The over of the last ball has started, so the next over is open...
  const nextOver = lastBall.over + 1;
  if (nextOver < config.oversPerInnings) {
    return { game: lastBall.game, innings: lastBall.innings, over: nextOver };
  }
  // ...unless that was the last over of the innings.
  if (lastBall.innings === 1) {
    return { game: lastBall.game, innings: 2, over: 0 };
  }
  return { game: lastBall.game + 1, innings: 1, over: 0 }; // first over of the next game
}

// Returns an error message if this {innings, over} can't be predicted now,
// or null if it is allowed.
export function checkPredictionAllowed(open, innings, over) {
  if (innings !== 1 && innings !== 2) return 'innings must be 1 or 2';
  if (!Number.isInteger(over) || over < 0 || over >= config.oversPerInnings) {
    return `over must be a whole number from 0 to ${config.oversPerInnings - 1}`;
  }
  if (innings < open.innings || (innings === open.innings && over < open.over)) {
    return 'Predictions for this over are locked (the over has already started)';
  }
  return null;
}

// Called by the simulator when an over finishes. Gives points to everyone
// who predicted this over, then tells all fans the leaderboard changed.
export async function scoreOver(matchId, game, innings, over, runsInOver) {
  const predictions = await Prediction.find({ matchId, game, innings, over, scored: false });

  for (const prediction of predictions) {
    prediction.points = pointsFor(prediction.bucket, runsInOver);
    prediction.actualRuns = runsInOver;
    prediction.scored = true;
    await prediction.save();
  }

  publish({
    matchId,
    message: {
      type: 'over_result',
      game,
      innings,
      over,
      runs: runsInOver,
      bucket: bucketFor(runsInOver),
      predictionsScored: predictions.length,
    },
  });

  if (predictions.length > 0) {
    publish({ matchId, message: { type: 'leaderboard', leaderboard: await getLeaderboard(matchId) } });
  }
}

// Total points per fan for this match, highest first.
export async function getLeaderboard(matchId, limit = 20) {
  const rows = await Prediction.aggregate([
    { $match: { matchId, scored: true } },
    {
      $group: {
        _id: '$userId',
        name: { $first: '$userName' },
        points: { $sum: '$points' },
        predictions: { $sum: 1 },
        correct: { $sum: { $cond: [{ $eq: ['$points', 10] }, 1, 0] } },
      },
    },
    { $sort: { points: -1, correct: -1, name: 1 } },
    { $limit: limit },
  ]);

  return rows.map((row, index) => ({
    rank: index + 1,
    userId: String(row._id),
    name: row.name,
    points: row.points,
    predictions: row.predictions,
    correct: row.correct,
  }));
}
