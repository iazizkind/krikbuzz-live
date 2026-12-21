// Connects to MongoDB.
// - If MONGODB_URI is set (e.g. MongoDB Atlas), we use it.
// - If not (local development / tests), we start a temporary in-memory MongoDB.
import mongoose from 'mongoose';
import config from './config.js';

let memoryServer = null;

export async function connectDatabase() {
  let uri = config.mongoUri;

  if (!uri) {
    if (config.isProduction) {
      throw new Error('MONGODB_URI must be set in production');
    }
    // Loaded only when needed, because it is a development-only package.
    const { MongoMemoryServer } = await import('mongodb-memory-server-core');
    memoryServer = await MongoMemoryServer.create();
    uri = memoryServer.getUri();
    console.log('Using a temporary in-memory MongoDB (data is lost on restart)');
  }

  await mongoose.connect(uri);
  // Make sure unique indexes exist before we start writing data.
  await mongoose.connection.syncIndexes();
  console.log('MongoDB connected');
}

export async function disconnectDatabase() {
  await mongoose.disconnect();
  if (memoryServer) {
    await memoryServer.stop();
    memoryServer = null;
  }
}
