// Unit tests: small pure functions, no database needed.
import { describe, it, expect } from 'vitest';
import { oversText, runRate, emptyInnings, applyBall, buildScorecard, bucketFor, pointsFor } from '../server/scoreboard.js';
import { numbersAreGrounded, ruleBasedAnswer, blocklistCheck, REFUSAL, templateCommentary } from '../server/ai.js';
import { allowRequest, resetRateLimits } from '../server/rateLimit.js';
import { checkPredictionAllowed } from '../server/predictions.js';

// Helper to make a ball quickly.
function ball(fields) {
  return {
    innings: 1,
    battingTeam: 'A',
    batter: 'Bat 1',
    bowler: 'Bowl 1',
    runs: 0,
    extras: 0,
    extraType: null,
    isLegal: true,
    isWicket: false,
    ...fields,
  };
}

describe('scoreboard maths', () => {
  it('counts only legal balls in overs', () => {
    expect(oversText(0)).toBe('0.0');
    expect(oversText(6)).toBe('1.0');
    expect(oversText(27)).toBe('4.3');
  });

  it('calculates run rate per over', () => {
    expect(runRate(0, 0)).toBe(0);
    expect(runRate(45, 27)).toBe(10);
    expect(runRate(10, 6)).toBe(10);
    expect(runRate(7, 4)).toBe(10.5);
  });

  it('adds wides and no-balls as runs but not as balls', () => {
    const inn = emptyInnings('A');
    applyBall(inn, ball({ runs: 4 }));
    applyBall(inn, ball({ extras: 1, extraType: 'wide', isLegal: false }));
    applyBall(inn, ball({ extras: 1, extraType: 'noball', isLegal: false }));
    applyBall(inn, ball({ isWicket: true }));
    expect(inn.runs).toBe(6);
    expect(inn.legalBalls).toBe(2);
    expect(inn.wickets).toBe(1);
    expect(inn.extras).toBe(2);
    // The wide is not a ball faced, the no-ball is.
    expect(inn.batters['Bat 1'].balls).toBe(3);
    expect(inn.bowlers['Bowl 1'].runs).toBe(6);
  });

  it('builds a scorecard for two innings', () => {
    const card = buildScorecard([
      ball({ runs: 6 }),
      ball({ runs: 1 }),
      ball({ innings: 2, battingTeam: 'B', runs: 4 }),
    ]);
    expect(card).toHaveLength(2);
    expect(card[0]).toMatchObject({ team: 'A', runs: 7, overs: '0.2' });
    expect(card[1]).toMatchObject({ team: 'B', runs: 4, overs: '0.1' });
  });
});

describe('prediction scoring', () => {
  it('puts runs in the right bucket', () => {
    expect(bucketFor(0)).toBe('0-5');
    expect(bucketFor(5)).toBe('0-5');
    expect(bucketFor(6)).toBe('6-10');
    expect(bucketFor(10)).toBe('6-10');
    expect(bucketFor(11)).toBe('11+');
  });

  it('gives 10 for right, 3 for next bucket, 0 otherwise', () => {
    expect(pointsFor('6-10', 8)).toBe(10);
    expect(pointsFor('0-5', 8)).toBe(3);
    expect(pointsFor('11+', 8)).toBe(3);
    expect(pointsFor('0-5', 14)).toBe(0);
    expect(pointsFor('11+', 2)).toBe(0);
  });

  it('locks overs that have started', () => {
    // Tests run with 2 overs per innings (see vitest.config.js).
    const open = { game: 1, innings: 1, over: 1 };
    expect(checkPredictionAllowed(open, 1, 1)).toBeNull();
    expect(checkPredictionAllowed(open, 1, 0)).toMatch(/locked/);
    expect(checkPredictionAllowed(open, 2, 0)).toBeNull(); // next innings is fine
    expect(checkPredictionAllowed(open, 3, 0)).toMatch(/innings/);
    expect(checkPredictionAllowed(open, 1, 5)).toMatch(/over must be/);
  });
});

describe('AI guardrails', () => {
  it('accepts answers whose numbers are all in the facts', () => {
    const facts = JSON.stringify({ topScorer: { name: 'Aarav', runs: 42, balls: 30 } });
    expect(numbersAreGrounded('Aarav has 42 runs off 30 balls.', facts)).toBe(true);
  });

  it('rejects answers with invented numbers', () => {
    const facts = JSON.stringify({ topScorer: { name: 'Aarav', runs: 42, balls: 30 } });
    expect(numbersAreGrounded('Aarav has 57 runs.', facts)).toBe(false);
  });

  it('rule-based answers use the facts or refuse', () => {
    const facts = {
      topScorer: { name: 'Aarav Mehta', team: 'Mumbai Mavericks', runs: 42, balls: 30 },
      battingTeam: 'Mumbai Mavericks',
      score: '80/2',
      overs: '8.3',
      runRate: 9.41,
      innings: [{ team: 'Mumbai Mavericks', sixes: 3, fours: 7 }],
    };
    expect(ruleBasedAnswer('Who is the top scorer?', facts)).toContain('Aarav Mehta');
    expect(ruleBasedAnswer('Who is the top scorer?', facts)).toContain('42');
    expect(ruleBasedAnswer('What is the weather in Mumbai?', facts)).toBe(REFUSAL);
  });

  it('blocks abusive words but allows cricket banter', () => {
    expect(blocklistCheck('you are a chutiya')).not.toBeNull();
    expect(blocklistCheck('What a shot! Terrible bowling though')).toBeNull();
  });

  it('writes template commentary from ball data', () => {
    const text = templateCommentary(ball({ runs: 6, batter: 'Aarav', bowler: 'Karthik' }));
    expect(text).toContain('Karthik to Aarav');
    expect(text).toContain('SIX');
  });
});

describe('rate limiter', () => {
  it('allows 5 requests per window, then blocks', () => {
    resetRateLimits();
    for (let i = 0; i < 5; i++) expect(allowRequest('test-user', 5, 10000)).toBe(true);
    expect(allowRequest('test-user', 5, 10000)).toBe(false);
    expect(allowRequest('other-user', 5, 10000)).toBe(true);
  });
});
