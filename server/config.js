// All settings in one place. Values come from the .env file (or the host's
// environment variables). If a value is missing we use a safe default.
import dotenv from 'dotenv';

dotenv.config({ quiet: true });

const isProduction = process.env.NODE_ENV === 'production';

const config = {
  port: Number(process.env.PORT) || 3000,
  isProduction,

  // Database. If this is empty in development we start a temporary
  // in-memory MongoDB so you can run the app without any account.
  mongoUri: process.env.MONGODB_URI || '',

  // Secret used to sign login tokens. Must be set in production.
  jwtSecret: process.env.JWT_SECRET || 'dev-only-secret-change-me',

  // The first admin account is created from these two values on startup.
  adminEmail: process.env.ADMIN_EMAIL || '',
  adminPassword: process.env.ADMIN_PASSWORD || '',

  // AI (any OpenAI-compatible API: Groq, OpenRouter, ...). Groq by default.
  aiApiKey: process.env.AI_API_KEY || '',
  aiBaseUrl: process.env.AI_BASE_URL || 'https://api.groq.com/openai/v1',
  // A different model for each job, so each job has its own usage limit.
  commentaryModel: process.env.COMMENTARY_MODEL || 'qwen/qwen3.8-27b',
  askModel: process.env.ASK_MODEL || 'openai/gpt-oss-120b',
  moderationModel: process.env.MODERATION_MODEL || 'openai/gpt-oss-safeguard-20b',

  // Optional second AI provider, used FIRST for commentary (one call per
  // ball). If it is busy or over its limit, Groq above is used instead.
  // Any OpenAI-compatible service works, e.g. Cerebras or Google Gemini.
  commentaryAiApiKey: process.env.COMMENTARY_AI_API_KEY || '',
  commentaryAiBaseUrl: process.env.COMMENTARY_AI_BASE_URL || '',
  commentaryAiModel: process.env.COMMENTARY_AI_MODEL || '',

  // Simulator settings
  ballIntervalMs: Number(process.env.BALL_INTERVAL_MS) || 2500,
  oversPerInnings: Number(process.env.OVERS_PER_INNINGS) || 10,

  // Optional: Redis for running 2+ server instances (good-to-have G1)
  redisUrl: process.env.REDIS_URL || '',
};

if (isProduction && !process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET must be set in production');
}

export default config;
