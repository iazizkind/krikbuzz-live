// The ball simulator. It plays a never-ending demo match: one ball every
// few seconds. When a match ends, a new "game" starts straight away.
//
// For every ball it:
//   1. makes up a random outcome (dot, 1, 4, six, wicket, wide ...)
//   2. updates the score using applyBall() from scoreboard.js
//   3. saves the ball in MongoDB with the next sequence number (seq)
//   4. publishes it so every connected fan gets it
//   5. starts the slow work (AI commentary, prediction scoring) WITHOUT
//      waiting for it, so the live feed is never blocked.
import config from './config.js';
import { Ball } from './models.js';
import { emptyInnings, applyBall, oversText, runRate } from './scoreboard.js';
import { publish } from './pubsub.js';
import { templateCommentary, addAiCommentary, createInningsSummary } from './ai.js';
import { scoreOver } from './predictions.js';
import { sendWicketPush } from './push.js';

export const TEAM_A = 'Mumbai Mavericks';
export const TEAM_B = 'Chennai Chargers';

const PLAYERS = {
  [TEAM_A]: [
    'Aarav Mehta', 'Rohan Desai', 'Vikram Rao', 'Arjun Nair', 'Siddharth Kulkarni',
    'Kunal Joshi', 'Manav Patil', 'Dev Malhotra', 'Nikhil Bhatt', 'Om Pawar', 'Yash Gokhale',
  ],
  [TEAM_B]: [
    'Karthik Iyer', 'Pranav Raman', 'Surya Krishnan', 'Adithya Menon', 'Varun Subramanian',
    'Harish Kumar', 'Naveen Pillai', 'Sanjay Murali', 'Rahul Venkat', 'Mani Selvam', 'Gokul Prasad',
  ],
};

// Chance of each outcome, out of 100.
const OUTCOMES = [
  { chance: 33, runs: 0 },
  { chance: 30, runs: 1 },
  { chance: 10, runs: 2 },
  { chance: 2, runs: 3 },
  { chance: 12, runs: 4 },
  { chance: 5, runs: 6 },
  { chance: 5, wicket: true },
  { chance: 2, extra: 'wide' },
  { chance: 1, extra: 'noball' },
];

const WICKET_TYPES = ['bowled', 'caught', 'lbw', 'run out', 'stumped'];

// ---------- Simulator state (kept in memory) ----------
let matchId = 'demo';
let seq = 0; // last saved sequence number
let lastGame = 0; // last game number
let state = null; // the game being played right now
let timer = null;
let busy = false; // true while a ball is being saved
let needsReload = false; // true after a failed save: read the last seq again
let intervalMs = config.ballIntervalMs;

function pickOutcome() {
  let roll = Math.random() * 100;
  for (const outcome of OUTCOMES) {
    if (roll < outcome.chance) return outcome;
    roll -= outcome.chance;
  }
  return OUTCOMES[0];
}

function randomItem(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function startNewGame() {
  lastGame += 1;
  // Teams take turns to bat first in each new game.
  const battingFirst = lastGame % 2 === 1 ? TEAM_A : TEAM_B;
  const bowlingFirst = battingFirst === TEAM_A ? TEAM_B : TEAM_A;
  state = {
    game: lastGame,
    innings: 1,
    battingTeam: battingFirst,
    bowlingTeam: bowlingFirst,
    inn: emptyInnings(battingFirst),
    striker: 0, // index into the batting team's player list
    nonStriker: 1,
    nextBatter: 2,
    overRuns: 0, // runs in the current over (for predictions)
    target: null,
    inningsOver: false,
    matchOver: false,
  };
}

function startSecondInnings() {
  const newBatting = state.bowlingTeam;
  state.bowlingTeam = state.battingTeam;
  state.battingTeam = newBatting;
  state.innings = 2;
  state.inn = emptyInnings(newBatting);
  state.striker = 0;
  state.nonStriker = 1;
  state.nextBatter = 2;
  state.overRuns = 0;
  state.inningsOver = false;
}

function resultText() {
  const runs = state.inn.runs;
  if (runs >= state.target) {
    return `${state.battingTeam} won by ${10 - state.inn.wickets} wickets`;
  }
  if (runs === state.target - 1) return 'Match tied';
  return `${state.bowlingTeam} won by ${state.target - 1 - runs} runs`;
}

// Creates the next ball and updates the game state. Does not save anything.
function makeNextBall() {
  if (!state || state.matchOver) startNewGame();
  else if (state.inningsOver) startSecondInnings();

  const outcome = pickOutcome();
  const overIndex = Math.floor(state.inn.legalBalls / 6);
  const batters = PLAYERS[state.battingTeam];
  const bowlers = PLAYERS[state.bowlingTeam].slice(6); // last 5 players bowl

  const ball = {
    matchId,
    seq: seq + 1,
    game: state.game,
    innings: state.innings,
    over: overIndex,
    battingTeam: state.battingTeam,
    bowlingTeam: state.bowlingTeam,
    batter: batters[state.striker],
    bowler: bowlers[overIndex % bowlers.length],
    runs: outcome.runs || 0,
    extras: outcome.extra ? 1 : 0,
    extraType: outcome.extra || null,
    isLegal: !outcome.extra,
    isWicket: Boolean(outcome.wicket),
    wicketType: outcome.wicket ? randomItem(WICKET_TYPES) : null,
    target: state.target,
    overEnd: false,
    inningsEnd: false,
    matchEnd: false,
    result: null,
    createdAt: new Date(),
  };

  // Update the score (the same function the scorecard API uses).
  applyBall(state.inn, ball);
  state.overRuns += ball.runs + ball.extras;

  ball.ballInOver = state.inn.legalBalls - overIndex * 6;
  ball.score = {
    runs: state.inn.runs,
    wickets: state.inn.wickets,
    overs: oversText(state.inn.legalBalls),
    runRate: runRate(state.inn.runs, state.inn.legalBalls),
  };

  // Who faces the next ball?
  if (ball.isWicket) {
    state.striker = state.nextBatter; // new batter comes in
    state.nextBatter += 1;
  } else if (ball.runs % 2 === 1) {
    [state.striker, state.nonStriker] = [state.nonStriker, state.striker];
  }

  // Over finished? (6 legal balls)
  ball.overEnd = ball.isLegal && state.inn.legalBalls % 6 === 0;
  if (ball.overEnd) {
    [state.striker, state.nonStriker] = [state.nonStriker, state.striker];
  }

  // Innings finished?
  const allOut = state.inn.wickets >= 10;
  const oversDone = state.inn.legalBalls >= config.oversPerInnings * 6;
  const chased = state.innings === 2 && state.inn.runs >= state.target;
  ball.inningsEnd = allOut || oversDone || chased;

  if (ball.inningsEnd) {
    if (state.innings === 1) {
      state.target = state.inn.runs + 1;
      state.inningsOver = true;
    } else {
      state.matchOver = true;
      ball.matchEnd = true;
      ball.result = resultText();
    }
  }

  ball.commentary = templateCommentary(ball);
  return ball;
}

// The demo match never ends, so old balls would pile up and make
// "send me every ball" very slow. We keep only the latest games.
const GAMES_TO_KEEP = 20;

export async function deleteOldBalls(id, latestGame) {
  const oldestToKeep = latestGame - GAMES_TO_KEEP + 1;
  const result = await Ball.deleteMany({ matchId: id, game: { $lt: oldestToKeep } });
  if (result.deletedCount > 0) console.log(`Clean-up: deleted ${result.deletedCount} old balls`);
}

// Finds the last saved ball, so we continue from the right numbers.
async function loadLastBall() {
  const lastBall = await Ball.findOne({ matchId }).sort({ seq: -1 });
  seq = lastBall ? lastBall.seq : 0;
  lastGame = lastBall ? lastBall.game : 0;
  state = null; // a fresh game starts on the next ball
  needsReload = false;
}

// Makes one ball, saves it and sends it to everyone.
export async function bowlOneBall() {
  if (busy) return; // the previous ball is still being saved
  busy = true;
  try {
    if (needsReload) await loadLastBall();
    const ball = makeNextBall();
    const overRuns = state.overRuns;
    if (ball.overEnd || ball.inningsEnd) state.overRuns = 0;

    await Ball.create(ball);
    seq = ball.seq; // only move forward after a successful save

    // Send to every fan right away.
    publish({ matchId, message: { type: 'ball', ...ball } });

    // Slow work in the background. We do NOT "await" these, so a slow AI
    // never delays the next ball.
    addAiCommentary(ball).catch((err) => console.error('AI commentary failed:', err.message));
    if (ball.overEnd || ball.inningsEnd) {
      scoreOver(matchId, ball.game, ball.innings, ball.over, overRuns).catch((err) =>
        console.error('Scoring predictions failed:', err.message)
      );
    }
    if (ball.matchEnd) {
      deleteOldBalls(matchId, ball.game).catch((err) => console.error('Clean-up failed:', err.message));
    }
    if (ball.isWicket) {
      sendWicketPush(ball).catch((err) => console.error('Wicket push failed:', err.message));
    }
    if (ball.inningsEnd) {
      createInningsSummary(matchId, ball.game, ball.innings).catch((err) =>
        console.error('Innings summary failed:', err.message)
      );
    }
  } catch (err) {
    // Something went wrong: the database is down, or another server already
    // used this seq (this happens for a few seconds while Render updates the
    // site). Read the last ball again next time and start a clean new game,
    // so our memory never disagrees with the database.
    console.error('Could not bowl a ball:', err.message);
    needsReload = true;
  } finally {
    busy = false;
  }
}

export async function startSimulator(id = 'demo') {
  matchId = id;
  // Continue the sequence numbers from where the database left off.
  await loadLastBall();
  deleteOldBalls(matchId, lastGame).catch((err) => console.error('Clean-up failed:', err.message));

  stopSimulator();
  timer = setInterval(bowlOneBall, intervalMs);
  console.log(`Simulator running: match "${matchId}", one ball every ${intervalMs} ms`);
}

export function stopSimulator() {
  if (timer) clearInterval(timer);
  timer = null;
}

export function isSimulatorRunning() {
  return timer !== null;
}

// Admin controls (POST /api/matches/demo/simulate)
export async function runControl(control) {
  if (control.action === 'ball') {
    await bowlOneBall();
  } else if (control.action === 'restart') {
    state = null; // next ball starts a brand new game
  } else if (control.action === 'speed') {
    // Never slower than one ball every 3 seconds (the rule of the task).
    intervalMs = Math.min(3000, Math.max(500, Number(control.speedMs) || 2500));
    if (timer) {
      clearInterval(timer);
      timer = setInterval(bowlOneBall, intervalMs);
    }
  }
}

export function getSimulatorInfo() {
  return { running: isSimulatorRunning(), intervalMs, game: lastGame };
}
