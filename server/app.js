// Builds the Express app (all HTTP routes). It does NOT start listening;
// index.js does that. Keeping them apart lets the tests use the app directly.
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import authRoutes from './routes/authRoutes.js';
import matchRoutes from './routes/matchRoutes.js';
import pushRoutes from './routes/pushRoutes.js';
import { getStats } from './stats.js';
import { countAllViewers } from './hub.js';
import { getSimulatorInfo } from './simulator.js';
import { usingRedis } from './pubsub.js';
import { isLeader } from './leader.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1); // correct client IPs behind Render/Railway
  app.use(express.json({ limit: '20kb' }));

  // Allow the API to be called from other websites/tools. This is safe
  // because we use Bearer tokens, not cookies.
  app.use((req, res, next) => {
    res.set('Access-Control-Allow-Origin', '*');
    res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });

  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok' });
  });

  // Live numbers about this server (fans connected, fan-out speed, AI health).
  app.get('/api/stats', (req, res) => {
    res.json(
      getStats({
        connectedFans: countAllViewers(),
        redis: usingRedis(),
        leader: isLeader(),
        simulator: getSimulatorInfo(),
      })
    );
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/matches', matchRoutes);
  app.use('/api/push', pushRoutes);

  // Unknown API route
  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  // Serve the built React app (client/dist) for every other URL.
  const here = path.dirname(fileURLToPath(import.meta.url));
  const clientDist = path.join(here, '..', 'client', 'dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get('/{*any}', (req, res) => {
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  // Error handler: bad JSON -> 400, anything else -> 500.
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Invalid JSON body' });
    }
    console.error(err);
    res.status(500).json({ error: 'Something went wrong on the server' });
  });

  return app;
}
