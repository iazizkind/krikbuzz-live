# Krikbuzz Live 🏏

![CI](https://github.com/iazizkind/krikbuzz-live/actions/workflows/ci.yml/badge.svg)

**Live demo:** https://krikbuzz-live-apqn.onrender.com  ·  health: [/api/health](https://krikbuzz-live-apqn.onrender.com/api/health)  ·  live stats: [/api/stats](https://krikbuzz-live-apqn.onrender.com/api/stats)

A real-time cricket match centre with AI. A built-in simulator plays a never-ending
demo match (`demo`), bowling one ball every 2.5 seconds. Fans watch the live
scoreboard, read AI commentary, predict the next over, chat, and "Ask the match".

**Stack:** Node.js + Express + `ws` (WebSockets) · MongoDB (Mongoose) · React + Vite
(plain CSS) · Groq LLM (any OpenAI-compatible API) · optional Redis for 2+ servers.

---

**Design, data model and trade-offs:** [ARCHITECTURE.md](ARCHITECTURE.md)

## Test logins

| Where | Role | How to log in |
|---|---|---|
| Live site | Fan | Sign up with any email and a password of 6 or more characters. The email is not checked. |
| Your computer | Fan | Sign up the same way. |
| Your computer | Admin | `admin@krikbuzz.test` / `admin12345`, from `.env.example` |

Watching the match, the scorecard, the leaderboard and "Ask the match" need no login.

## Feature status

| Requirement | Status | Notes |
|---|---|---|
| M1 Auth and roles | Done | Roles are checked on the server |
| M2 Live feed | Done | Every ball stored with a `seq`; the latest 20 games are kept |
| M3 Realtime and replay | Done | Tested with 50 clients on the live site |
| M4 Predictions | Done | Locking, 10/3 points, live leaderboard |
| M5 Fan chat | Done | 5 messages per 10 s, AI moderation |
| M6 AI commentary and Ask | Done | On the free AI plan, some balls keep the template line |
| M7 Product quality | Done | Mobile-first, with loading, empty and error states |
| G1 Two servers with Redis | Built | The live site runs one server, so Redis is off there |
| G2 Innings summary | Done | 3 highlights |
| Bonus: PWA, wicket alerts, voice Ask | Built | Not yet tested on a real phone |

## Run it on your computer

```bash
npm install
cp .env.example .env      # Windows: copy .env.example .env
npm run dev               # server on :3000, website on http://localhost:5173
```

- With no `MONGODB_URI`, a temporary in-memory MongoDB starts automatically. The
  first run downloads it, which can take a few minutes. Data is lost on restart.
- With no `AI_API_KEY`, everything still works: commentary uses templates, and
  "Ask the match" uses keyword answers.
- The admin login comes from `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `.env`.

Production-style run: `npm run build` then `npm start` (open http://localhost:3000).

## Tests

```bash
npm test                                            # unit + API contract + WebSocket tests
npm run load-test -- http://localhost:3000 50 30    # 50 WebSocket clients for 30 s
```

The load test checks that every client gets every ball and how quickly
(first-to-last-client spread). It also checks the reconnect replay: one client
drops off for 7 seconds and must come back with no gaps.

## Deploy (free)

1. **MongoDB Atlas:** create a free M0 cluster and a database user. Under
   *Network Access* allow `0.0.0.0/0`. Copy the connection string.
2. **Groq:** create an API key at console.groq.com.
3. **Render:** push this repo to GitHub, then *New → Blueprint* (it reads
   `render.yaml`). Fill in `MONGODB_URI`, `AI_API_KEY`, `ADMIN_EMAIL` and
   `ADMIN_PASSWORD`.
4. Render's free plan sleeps after 15 minutes without visitors, which would pause
   the live match. Add a free UptimeRobot monitor that hits `/api/health` every
   5 minutes, or use a paid plan.

---

## API (the required contract)

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/api/health` | – | `{ "status": "ok" }` |
| POST | `/api/auth/signup` | – | `{email,password,name}` → `201 {token,user}`. Role is always `fan`. |
| POST | `/api/auth/login` | – | `{email,password}` → `{token,user}` |
| GET | `/api/auth/me` | Bearer | current user |
| GET | `/api/matches` | – | `{ matches: [...] }` |
| GET | `/api/matches/:id` | – | match info, last 30 balls, `openOver` |
| GET | `/api/matches/:id/balls?since=<seq>` | – | `{ balls: [...] }` every ball after `seq`, in order |
| GET | `/api/matches/:id/scorecard` | – | batting and bowling card for the current game |
| POST | `/api/matches/:id/predictions` | Bearer | `{innings, over, bucket}`. `bucket` is `0-5`, `6-10` or `11+`. Over is 0-based. `409` if duplicate or locked. |
| GET | `/api/matches/:id/predictions/me` | Bearer | my predictions this game |
| GET | `/api/matches/:id/leaderboard` | – | `{ leaderboard: [...] }` |
| GET | `/api/matches/:id/chat` | – | last 50 messages |
| POST | `/api/matches/:id/chat` | Bearer | `{text}`. `429` over 5 per 10 s; `422` if blocked by moderation. |
| POST | `/api/matches/:id/ask` | optional | `{question}` → `{ answer }` |
| GET | `/api/matches/:id/summaries` | – | AI innings summaries |
| GET | `/api/matches/:id/moderation` | **admin** | blocked chat messages and counts |
| GET | `/api/stats` | – | live server numbers: fans connected, fan-out time, AI health, chat counts |
| GET | `/api/push/public-key` | – | key the browser needs to turn on wicket alerts |
| POST | `/api/push/subscribe` | – | `{matchId, subscription}` saves a browser for wicket alerts |
| POST | `/api/push/unsubscribe` | – | `{endpoint}` turns alerts off |
| POST | `/api/matches/:id/simulate` | **admin** | `{action: "ball" \| "restart" \| "speed", speedMs}` |
| WS | `/ws?matchId=<id>&since=<seq>` | – | every ball is `{"type":"ball","seq":N,...}` |

Other WebSocket message types: `commentary` (AI line for a ball, sent later),
`chat`, `over_result`, `leaderboard`, `summary`, `hello`.

### Ball fields

`seq, game, innings, over (0-based), ballInOver, battingTeam, bowlingTeam, batter,
bowler, runs, extras, extraType (wide|noball|null), isLegal, isWicket, wicketType,
score {runs, wickets, overs, runRate}, target, overEnd, inningsEnd, matchEnd,
result, commentary, commentarySource, createdAt`

---

## How it works

```mermaid
flowchart LR
  Fan["📱 Fan's phone<br/>React app"] -- "HTTP /api" --> API["Express API"]
  Fan <-- "WebSocket /ws?since=seq" --> Hub["WebSocket hub"]
  Sim["Ball simulator<br/>1 ball / 2.5 s"] -- "1. save ball (seq)" --> DB[("MongoDB")]
  Sim -- "2. publish" --> PS["Pub/sub<br/>(Redis when 2+ servers)"]
  PS --> Hub
  Sim -. "3. later, never blocking" .-> AI["LLM (Groq)<br/>commentary · ask · moderation"]
  API --> DB
  API --> AI
  Sim -. "wicket" .-> Push["Web Push"] -.-> Fan
```

### Project layout

```
server/
  index.js        starts everything
  app.js          Express app + routes
  config.js       settings from .env
  db.js           MongoDB connection
  models.js       User, Match, Ball, Prediction, ChatMessage, Summary
  auth.js         JWT tokens, requireAuth, requireAdmin
  routes/         authRoutes.js, matchRoutes.js
  simulator.js    the never-ending demo match
  scoreboard.js   cricket maths (overs, run rate, scorecard, prediction points)
  hub.js          WebSocket fan-out + reconnect replay
  pubsub.js       local or Redis pub/sub
  leader.js       only one server runs the simulator
  predictions.js  open over, scoring, leaderboard
  rateLimit.js    5 messages / 10 s
  ai.js           commentary, ask, moderation, summaries + guardrails
  push.js         Web Push wicket alerts
  stats.js        live counters for /api/stats
client/src/
  App.jsx, useLiveMatch.js (WebSocket + reconnect), components/*
tests/            unit.test.js, api.test.js, commentary-fallback.test.js
scripts/          load-test.js
```

### 1. Sequenced balls and a correct scorecard (M2)
Every ball gets the next `seq` (1, 2, 3, …). A **unique index on
`{matchId, seq}`** means a seq can never be stored twice. All score maths lives
in `scoreboard.js` → `applyBall()`. The simulator uses it for the live score on
each ball, and the scorecard API rebuilds the same numbers from the stored balls.
Overs count **legal balls only**: wides and no-balls add runs but not balls.
The demo match never ends, so the server keeps the latest 20 games and deletes
older balls. The `seq` numbers keep going up and are never reused.

### 2. How a reconnecting fan gets missed balls (M3)
1. The browser always remembers the last `seq` it received.
2. When the connection drops, it reconnects after 1 s, 2 s, 4 s … (max 10 s), or
   immediately when the phone comes back online, with `/ws?since=<lastSeq>`.
3. The server **adds the socket to the match room first**, marked "catching up".
   Any live ball that arrives now is queued for that socket.
4. It loads every ball with `seq > since` from MongoDB and sends them in order.
5. Then it sends the queued live balls, skipping any `seq` it already sent.
6. Result: no gaps, no duplicates, always in order. The client also ignores any
   `seq` it already has, as a second safety net.

### 3. Predictions (M4)
- Fans predict the runs bucket for an over that **hasn't started**. An over is
  locked as soon as its first delivery (even a wide) is bowled. The server
  checks this against the latest stored ball.
- **One prediction per fan per over** is enforced by MongoDB itself with a
  unique index on `{matchId, game, innings, over, userId}`. A second one
  returns `409`, even when two requests arrive at the same moment.
- When an over ends, the simulator scores it: 10 points for the right bucket,
  3 for the bucket next to it. The new leaderboard is then pushed to everyone.
- The demo match loops forever, so every loop gets a `game` number.

### 4. Chat (M5)
Rate limit: a sliding window of 5 messages per 10 s per user (`429`). Moderation
first checks a word list (English + Hindi/Hinglish), then asks the AI ALLOW or
BLOCK. Blocked messages return `422` and are saved as `blocked` for review, but
never shown to fans.

### 5. How we stop the AI from inventing stats (M6)
- **Commentary** is generated from that single ball's data only. The ball is sent
  to fans *immediately* with a template line; the AI line arrives later as a
  `commentary` message, so the AI can never block or slow the live feed.
- **Ask the match:** our code computes all the facts from MongoDB (scorecard,
  top scorer, best bowler, target, required rate …) and gives the AI only that
  JSON, with strict rules: use only this data, otherwise reply with a fixed
  refusal.
- **Number check:** every number in the AI's answer must appear in our facts.
  If it doesn't, the answer is thrown away and a rule-based answer built by our
  code is used instead.
- If the AI is down or rate-limited, keyword-based answers and template text keep
  the app working.

### AI models and free-tier limits
Free AI plans allow only a limited number of calls per day for each model, and
commentary needs one call per ball (24 a minute). So:
- **Each AI job uses its own model**, so each has its own limit. Ask and summaries
  use `openai/gpt-oss-120b`, and moderation uses Groq's safety model
  `openai/gpt-oss-safeguard-20b`.
- **Commentary has a fallback chain** (`COMMENTARY_MODELS`, comma separated):
  `qwen/qwen3.8-27b`, then `openai/gpt-oss-20b`, then the template line. When a
  model reaches its limit it is skipped, so the next one takes over. The live
  feed never waits for any of them.
- Models were picked by testing them on real balls. `allam-2-7b` was rejected
  because it called the team score the batter's runs. The number check can't
  catch that (the number exists in the data), so the prompt now says it too.
- **AI commentary is only generated while fans are watching**, to save the limit.
- On a `429`, a model is paused for as long as its `Retry-After` header says. On
  `401`/`402`/`403` (bad key or a paid plan needed), it is paused for 10 minutes.
- `/api/stats` → `ai.byModel` shows how many calls each model handled.

### 6. Scaling to 2 servers (G1)
Set `REDIS_URL` on both servers. Every event (ball, chat, leaderboard) is
published to a Redis channel, and every server forwards it to its own connected
fans. A Redis key with a 15-second expiry picks one **leader** that runs the
simulator. If the leader dies, another server takes over.

### 7. What breaks first at 100,000 fans?
1. **One Node process holding all the WebSockets.** At 100k sockets, sending
   every ball to everyone takes too long on one CPU core, and memory runs out.
   Fix: many hub servers behind a load balancer, connected with Redis pub/sub
   (already supported), so each holds about 10–20k fans.
2. **Reconnect storms.** If a network blip drops 100k fans, they all reconnect
   and replay from MongoDB at once. Fix: random delay (jitter) on reconnect, and
   keep the last few hundred balls in memory or Redis instead of querying MongoDB.
3. **Database load** from 100k people loading the page. Fix: cache
   `GET /matches/:id` and the scorecard for 1 s, and add MongoDB read replicas.
4. **In-memory chat rate limit** only works per server. Fix: move it to Redis.
   Also, chat at 100k fans needs sampling or slow-mode.
5. **LLM cost and rate limits.** Commentary is one call per ball (shared by
   everyone, so that's fine), but Ask and moderation grow with fans. Fix: cache
   common questions, use a cheap moderation model, and queue requests.

---

## Proof that it works

**Tests:** 42 automated tests (`npm test`) cover the scoring maths, the AI
guardrails, every contract endpoint, roles, duplicate and locked predictions,
the chat rate limit and moderation, WebSocket replay, broken WebSocket data, and
the clean-up of old balls. They run on every push
(GitHub Actions, see the badge).

**Load test** (`npm run load-test -- http://localhost:3000 50 25`), 50 WebSocket
clients on one laptop:

```
Balls received by ALL 49 steady clients: 8/8
Worst spread between first and last client: 6 ms
Worst delay from server to last client: 10 ms
Reconnect test: client #1 got 10 balls, NO gaps, in order ✓
PASS ✓
```

The same test against the **live Render site** (free plan, Singapore), run from India:

```
Balls received by ALL 49 steady clients: 10/10
Worst spread between first and last client: 49 ms
Reconnect test: client #1 got 12 balls, NO gaps, in order ✓
PASS ✓
```

**Live numbers:** open `/api/stats` on the live site, or the **Admin** tab, to
see fans connected, how long each fan-out took, AI success rate, and how many AI
answers the number check rejected.

## Bonus features
- **PWA:** installable. The service worker caches the app and the latest
  match/scorecard API answers, so the scorecard opens offline.
- **Real push notifications for wickets:** tap 🔕 in the header. The server sends a
  Web Push message on every wicket, so the phone shows it **even when the app is
  closed**. The push keys are created once and stored in MongoDB, so there is
  nothing to set up. Works on the live (built) site in Chrome, Edge and Firefox on
  Android and desktop, and in Safari when the app is installed to the home screen.
- **Voice "Ask the match":** tap 🎤 (Chrome/Edge). The answer is read out loud.
- **Transparent AI answers:** every Ask answer says which ball the data goes up
  to, and whether it came from the AI (with every number checked) or straight
  from our own calculation.
- **Admin dashboard:** simulator controls, live server stats, and every blocked
  chat message with the reason.
- **AI innings summary** with 3 highlights when each innings ends (G2).

## AI usage log

**AI used to build it:** Claude Code (Anthropic) was used throughout. It wrote most
of the code, tests and documents from the author's instructions.

| Part | What AI did | What the author decided or did |
|---|---|---|
| Planning | Explained the brief and suggested a design | Chose Node.js, MongoDB, plain CSS and simple code |
| Server and website | Wrote the code | Ran the app and checked it in the browser |
| Tests | Wrote and ran the tests and the load test | |
| AI models | Compared models on real balls | Chose to use Groq only |
| Deployment | Wrote the Render config and helped find errors | Set up Atlas, Render, Groq and UptimeRobot |
| Bug fixing | Found and fixed a crash caused by broken WebSocket data | Approved the release |

**AI used inside the app:** Groq models write commentary and innings summaries,
answer "Ask the match" and moderate chat. See
[AI models and free-tier limits](#ai-models-and-free-tier-limits).
