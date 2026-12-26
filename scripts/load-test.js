// Load test: opens many WebSocket clients and checks that every client gets
// every ball, and how quickly.
//
// Usage:
//   node scripts/load-test.js <base-url> [clients] [seconds]
//   node scripts/load-test.js http://localhost:3000 50 30
//   node scripts/load-test.js https://your-app.onrender.com 50 30
//
// It also tests RECONNECT: client #1 disconnects for 7 seconds, reconnects
// with ?since=<its last seq>, and must end up with no missing balls.
import WebSocket from 'ws';

const baseUrl = process.argv[2] || 'http://localhost:3000';
const clientCount = Number(process.argv[3]) || 50;
const seconds = Number(process.argv[4]) || 30;
const wsUrl = baseUrl.replace(/^http/, 'ws') + '/ws?matchId=demo';

const clients = [];
// seq -> list of receive times (one per client)
const arrivals = new Map();
// seq -> time the server created the ball
const createdAt = new Map();

function openClient(index, since) {
  const client = clients[index] || { index, seqs: [] };
  clients[index] = client;
  const url = since ? `${wsUrl}&since=${since}` : wsUrl;
  client.socket = new WebSocket(url);
  client.socket.on('message', (data) => {
    const msg = JSON.parse(data.toString());
    if (msg.type !== 'ball') return;
    client.seqs.push(msg.seq);
    if (!client.reconnecting) {
      if (!arrivals.has(msg.seq)) arrivals.set(msg.seq, []);
      arrivals.get(msg.seq).push(Date.now());
      createdAt.set(msg.seq, new Date(msg.createdAt).getTime());
    }
  });
  return new Promise((resolve, reject) => {
    client.socket.on('open', resolve);
    client.socket.on('error', reject);
  });
}

async function main() {
  console.log(`Opening ${clientCount} clients to ${wsUrl} ...`);
  const opening = [];
  for (let i = 0; i < clientCount; i++) opening.push(openClient(i));
  await Promise.all(opening);
  console.log(`All connected. Listening for ${seconds} seconds...`);

  // Reconnect test with client #1 (not counted in the timing numbers).
  setTimeout(() => {
    const c = clients[1];
    c.reconnecting = true;
    c.socket.close();
    console.log('Client #1 disconnected (simulating lost network)...');
    setTimeout(() => {
      const last = c.seqs[c.seqs.length - 1];
      console.log(`Client #1 reconnecting with since=${last}`);
      openClient(1, last);
    }, 7000);
  }, 5000);

  await new Promise((r) => setTimeout(r, seconds * 1000));
  clients.forEach((c) => c.socket.close());

  // ---- Results ----
  // Only check balls that ALL steady clients could have received.
  const steady = clients.filter((c) => c.index !== 1);
  const seqs = [...arrivals.keys()].sort((a, b) => a - b);
  let complete = 0;
  let worstSpread = 0;
  let worstDelay = 0;

  for (const seq of seqs.slice(1, -1)) {
    const times = arrivals.get(seq);
    if (times.length >= steady.length) complete += 1;
    const spread = Math.max(...times) - Math.min(...times);
    worstSpread = Math.max(worstSpread, spread);
    worstDelay = Math.max(worstDelay, Math.max(...times) - createdAt.get(seq));
  }

  const checked = Math.max(0, seqs.length - 2);
  console.log('\n===== RESULTS =====');
  console.log(`Balls checked: ${checked}`);
  console.log(`Balls received by ALL ${steady.length} steady clients: ${complete}/${checked}`);
  console.log(`Worst spread between first and last client: ${worstSpread} ms`);
  console.log(`Worst delay from server to last client: ${worstDelay} ms (only accurate if clocks match, e.g. localhost)`);

  // Reconnect check: client #1 must have every seq from its first to last, in order.
  const r = clients[1].seqs;
  let gapFree = true;
  for (let i = 1; i < r.length; i++) {
    if (r[i] !== r[i - 1] + 1) gapFree = false;
  }
  console.log(`Reconnect test: client #1 got ${r.length} balls, ${gapFree ? 'NO gaps, in order ✓' : 'GAPS FOUND ✗'}`);

  // No balls at all means the live match has stopped, so that is a failure.
  const pass = checked > 0 && r.length > 0 && complete === checked && worstSpread < 1000 && gapFree;
  console.log(pass ? '\nPASS ✓' : '\nFAIL ✗');
  process.exit(pass ? 0 : 1);
}

main().catch((err) => {
  console.error('Load test failed:', err.message);
  process.exit(1);
});
