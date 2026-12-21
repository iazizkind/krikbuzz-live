// Settings for the tests (npm test).
export default {
  test: {
    include: ['tests/**/*.test.js'],
    environment: 'node',
    testTimeout: 30000,
    hookTimeout: 300000, // the first run may need to download a test MongoDB
    fileParallelism: false,
    // Tests always use a temporary in-memory database and no AI,
    // even if your .env has real values.
    env: {
      NODE_ENV: 'test',
      MONGODB_URI: '',
      AI_API_KEY: '',
      REDIS_URL: '',
      OVERS_PER_INNINGS: '2',
    },
  },
};
