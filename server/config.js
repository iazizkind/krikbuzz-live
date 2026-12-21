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
  commentaryModel: process.env.COMMENTARY_MODEL || 'llama-3.1-8b-instant',
  askModel: process.env.ASK_MODEL || 'llama-3.3-70b-versatile',
  moderationModel: process.env.MODERATION_MODEL || 'llama-3.3-70b-versatile',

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
