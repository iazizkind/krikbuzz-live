// Checks the order commentary uses: second provider -> Groq -> template.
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

const saved = { ...config };

beforeEach(() => {
  config.aiApiKey = 'groq-test-key';
  config.commentaryAiApiKey = 'extra-test-key';
  config.commentaryAiBaseUrl = 'https://extra.example.com/v1';
  config.commentaryAiModel = 'extra-model';
});

afterEach(() => {
  Object.assign(config, saved);
  vi.unstubAllGlobals();
});

describe('commentary providers', () => {
  it('tries the second provider first, then Groq', () => {
    const names = commentaryProviders().map((p) => p.name);
    expect(names).toEqual(['extra:extra-model', `groq:${config.commentaryModel}`]);
  });

  it('uses the second provider when it works', async () => {
    const fetch = vi.fn(async () => reply(200, 'Aarav Mehta launches it for six!'));
    vi.stubGlobal('fetch', fetch);
    expect(await aiCommentaryLine(ball)).toBe('Aarav Mehta launches it for six!');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][0]).toContain('extra.example.com');
  });

  it('falls back to Groq when the second provider is over its limit', async () => {
    const fetch = vi.fn(async (url) =>
      url.includes('extra.example.com') ? reply(429, '') : reply(200, 'Six from Aarav Mehta, 45 for 2!')
    );
    vi.stubGlobal('fetch', fetch);
    expect(await aiCommentaryLine(ball)).toBe('Six from Aarav Mehta, 45 for 2!');
    expect(fetch.mock.calls[1][0]).toContain('groq.com');
  });

  it('gives null (template stays) when every provider fails or invents numbers', async () => {
    // Different model names, so the pause from the test above doesn't apply.
    config.commentaryAiModel = 'extra-model-2';
    config.commentaryModel = 'groq-model-2';
    vi.stubGlobal('fetch', vi.fn(async () => reply(200, 'His 87th six of the season!')));
    expect(await aiCommentaryLine(ball)).toBeNull();
  });
});
