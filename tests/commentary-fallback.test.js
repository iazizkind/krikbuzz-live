// Checks the order commentary uses: model 1 -> model 2 -> template.
// fetch is replaced with a fake, so no real AI is called.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import config from '../server/config.js';
import { aiCommentaryLine, commentaryProviders } from '../server/ai.js';

const ball = {
  over: 4,
  ballInOver: 3,
  battingTeam: 'Mumbai Mavericks',
  batter: 'Aarav Mehta',
  bowler: 'Karthik Iyer',
  runs: 6,
  extraType: null,
  isWicket: false,
  score: { runs: 45, wickets: 2, overs: '4.3' },
  target: null,
  inningsEnd: false,
  result: null,
};

// A fake AI reply.
function reply(status, text) {
  return {
    status,
    ok: status === 200,
    headers: { get: () => null },
    json: async () => ({ choices: [{ message: { content: text } }] }),
  };
}

// Reads the model name out of a fake fetch call.
function modelOf(call) {
  return JSON.parse(call[1].body).model;
}

const savedKey = config.aiApiKey;
const savedModels = config.commentaryModels;

beforeEach(() => {
  config.aiApiKey = 'groq-test-key';
});

afterEach(() => {
  config.aiApiKey = savedKey;
  config.commentaryModels = savedModels;
  vi.unstubAllGlobals();
});

describe('commentary models', () => {
  it('uses no AI when there is no key', () => {
    config.aiApiKey = '';
    expect(commentaryProviders()).toEqual([]);
  });

  it('tries the models in the order given', () => {
    config.commentaryModels = ['model-a', 'model-b'];
    expect(commentaryProviders().map((p) => p.model)).toEqual(['model-a', 'model-b']);
  });

  it('uses the first model when it works', async () => {
    config.commentaryModels = ['first-ok', 'second-ok'];
    const fetch = vi.fn(async () => reply(200, 'Aarav Mehta launches it for six!'));
    vi.stubGlobal('fetch', fetch);
    expect(await aiCommentaryLine(ball)).toBe('Aarav Mehta launches it for six!');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(modelOf(fetch.mock.calls[0])).toBe('first-ok');
  });

  it('moves to the next model when the first is over its daily limit', async () => {
    config.commentaryModels = ['limited', 'backup'];
    const fetch = vi.fn(async (url, options) =>
      JSON.parse(options.body).model === 'limited' ? reply(429, '') : reply(200, 'Six from Aarav Mehta, 45 for 2!')
    );
    vi.stubGlobal('fetch', fetch);
    expect(await aiCommentaryLine(ball)).toBe('Six from Aarav Mehta, 45 for 2!');

    // The limited model is now paused, so the next ball goes straight to the backup.
    fetch.mockClear();
    await aiCommentaryLine(ball);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(modelOf(fetch.mock.calls[0])).toBe('backup');
  });

  it('pauses a model whose account needs payment (402)', async () => {
    config.commentaryModels = ['needs-payment'];
    const fetch = vi.fn(async () => reply(402, ''));
    vi.stubGlobal('fetch', fetch);
    expect(await aiCommentaryLine(ball)).toBeNull();
    await aiCommentaryLine(ball);
    expect(fetch).toHaveBeenCalledTimes(1); // not asked again
  });

  it('gives null (template stays) when the AI invents numbers', async () => {
    config.commentaryModels = ['inventor'];
    vi.stubGlobal('fetch', vi.fn(async () => reply(200, 'His 87th six of the season!')));
    expect(await aiCommentaryLine(ball)).toBeNull();
  });
});
