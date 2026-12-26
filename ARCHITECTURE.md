# Architecture

How Krikbuzz Live is built, what it stores, and why. Setup and the API list are
in [README.md](README.md).

## Diagram

```mermaid
flowchart LR
  Fan["Fan's browser<br/>React app"] -- "HTTP /api" --> API["Express API"]
  Fan <-- "WebSocket /ws?matchId=demo&since=seq" --> Hub["WebSocket hub"]
  Sim["Ball simulator<br/>1 ball every 2.5 s"] -- "1. save ball" --> DB[("MongoDB")]
  Sim -- "2. publish" --> PS["Pub/sub<br/>in memory, or Redis"]
  PS --> Hub
  Sim -. "3. later, never blocking" .-> AI["Groq LLM"]
  Hub -- "missed balls" --> DB
  API --> DB
  API -- "ask, moderation" --> AI
```

On the live site, one Node.js process on Render runs the API, the WebSocket hub
and the simulator, and also serves the React website. MongoDB runs on Atlas.

## What happens when a ball is bowled

1. `simulator.js` makes the next ball and gives it the next `seq` number.
2. The ball is saved in MongoDB with a template commentary line.
3. It is published, and `hub.js` sends it to every fan of that match.
4. After that, `ai.js` asks the AI for a better line. If it arrives and passes
   the checks, fans get it as a separate `commentary` message.
5. When an over ends, predictions are scored and the leaderboard is sent out.

The ball is saved **before** it is sent, so any ball a fan has seen can be replayed.

## How a reconnecting fan gets missed balls

```mermaid
sequenceDiagram
  participant F as Fan
  participant H as WebSocket hub
  participant D as MongoDB
  F->>H: connect with since=120
  H->>H: join the room, queue new live balls
  H->>D: find balls with seq above 120
  D-->>H: 121, 122, 123
  H-->>F: 121, 122, 123 in order
  H-->>F: queued live balls, skipping any already sent
```

Joining the room before reading the database matters. If the order were
reversed, a ball bowled in between would be lost.

## Data model

```mermaid
erDiagram
  MATCH ||--o{ BALL : has
  MATCH ||--o{ PREDICTION : has
  MATCH ||--o{ CHATMESSAGE : has
  MATCH ||--o{ SUMMARY : has
  USER ||--o{ PREDICTION : makes
  USER ||--o{ CHATMESSAGE : writes
```

| Collection | Main fields | Rule that protects it |
|---|---|---|
| `User` | `email`, `passwordHash`, `name`, `role` | `email` is unique |
| `Match` | `_id` (`demo`), `title`, `teams` | |
| `Ball` | `matchId`, `seq`, `game`, `innings`, `over`, `runs`, `extras`, `isLegal`, `isWicket`, `score`, `commentary` | `{matchId, seq}` is unique |
| `Prediction` | `matchId`, `game`, `innings`, `over`, `userId`, `bucket`, `points` | `{matchId, game, innings, over, userId}` is unique, so one prediction per fan per over |
| `ChatMessage` | `matchId`, `userId`, `text`, `blocked`, `blockReason` | blocked messages are kept for admins, never shown to fans |
| `Summary` | `game`, `innings`, `team`, `summary`, `highlights` | |
| `PushSubscription` | `endpoint`, `keys` | `endpoint` is unique |
| `Setting` | `_id`, `value` | holds the generated push keys |

`game` goes up by one each time the demo match starts again, so old predictions
never mix with new ones.

## Trade-offs

| Choice | Why | What it costs |
|---|---|---|
| Plain `ws`, not Socket.IO | The contract needs a plain WebSocket at `/ws` | We wrote reconnect and rooms ourselves |
| MongoDB | One ball is one document, and unique indexes stop duplicates | The scorecard is calculated in our own code |
| One server for everything | Simple to run, and free | If it stops, everything stops |
| Template line first, AI line later | The live feed never waits for the AI | A line can change shortly after it appears |
| Number check on AI answers | Rejects any number that isn't in our data | It can't catch a real number used in the wrong way |
| JWT login tokens | The server doesn't store sessions | A token can't be cancelled before it expires (7 days) |
| Keep only the latest 20 games | Loading every ball stays fast | Older balls can't be replayed |
| Redis is optional | One server doesn't need it | It must be set up before adding a second server |

## Known limits

- The login token is kept in the browser's `localStorage`, so a script injected
  into the page could read it.
- There is no limit on repeated login attempts, and no "forgot password".
- The chat rate limit is kept in memory, so it is counted separately on each server.
- Only the latest 20 games of balls are kept (over an hour of play), so a fan who
  was away longer can't replay the older ones.
- A client that connects with `since=0` is sent every stored ball. A real product
  would send the scorecard instead.
- The free AI plan has daily limits. When they run out, commentary uses template
  lines and "Ask the match" uses rule-based answers.

## What breaks first at 100,000 fans

The single Node.js process that holds every WebSocket. The fix is several servers
behind a load balancer, joined by Redis pub/sub. The full list, in order, is in
[README.md](README.md#7-what-breaks-first-at-100000-fans). The largest test so far
is 50 clients.
