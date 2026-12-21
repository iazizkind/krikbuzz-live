// Starts everything: database, HTTP server, WebSocket hub, simulator.
import http from 'node:http';
import bcrypt from 'bcryptjs';
import config from './config.js';
import { connectDatabase } from './db.js';
import { createApp } from './app.js';
import { Match, User } from './models.js';
import { startHub, broadcastLocal } from './hub.js';
import { startPubSub } from './pubsub.js';
import { checkLeadership, isLeader } from './leader.js';
import { startSimulator, stopSimulator, isSimulatorRunning, runControl } from './simulator.js';
import { TEAM_A, TEAM_B } from './simulator.js';
import { aiEnabled } from './ai.js';
import { setupPush } from './push.js';

// Every live event (from this server or, with Redis, from another one).
function handleEvent(event) {
  if (event.control) {
    // Admin commands only matter on the server that runs the simulator.
    if (isLeader()) runControl(event.control);
    return;
  }
  broadcastLocal(event.matchId, event.message);
}

// Creates the demo match and the admin account if they don't exist yet.
async function seed() {
  await Match.updateOne(
    { _id: 'demo' },
    { $set: { title: `${TEAM_A} vs ${TEAM_B}`, teams: [TEAM_A, TEAM_B] } },
    { upsert: true }
  );

  if (config.adminEmail && config.adminPassword) {
    const email = config.adminEmail.toLowerCase();
    const existing = await User.findOne({ email });
    if (!existing) {
      const passwordHash = await bcrypt.hash(config.adminPassword, 10);
      await User.create({ email, passwordHash, name: 'Admin', role: 'admin' });
      console.log(`Admin account created: ${email}`);
    } else if (existing.role !== 'admin') {
      existing.role = 'admin';
      await existing.save();
    }
  }
}

// Start the simulator if we are the leader, stop it if we are not.
async function updateLeadership() {
  try {
    const leader = await checkLeadership();
    if (leader && !isSimulatorRunning()) await startSimulator('demo');
    if (!leader && isSimulatorRunning()) stopSimulator();
  } catch (err) {
    console.error('Leader check failed:', err.message);
  }
}

async function main() {
  await connectDatabase();
  await seed();
  await setupPush();
  await startPubSub(handleEvent);

  const app = createApp();
  const server = http.createServer(app);
  startHub(server);

  await updateLeadership();
  setInterval(updateLeadership, 5000);

  server.listen(config.port, () => {
    console.log(`Krikbuzz Live running on http://localhost:${config.port}`);
    console.log(aiEnabled() ? 'AI: enabled' : 'AI: no AI_API_KEY set, using template text');
  });
}

main().catch((err) => {
  console.error('Failed to start:', err);
  process.exit(1);
});
