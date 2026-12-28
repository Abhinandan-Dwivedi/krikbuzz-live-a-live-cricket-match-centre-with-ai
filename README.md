# Krikbuzz Live — Real-Time Cricket Match Centre with AI

Krikbuzz Live is a mobile-first real-time cricket match centre featuring sub-second WebSocket score updates, race-free reconnect replay, an always-live looping `demo` match simulator, over-by-over predictions with live leaderboard, AI-moderated fan chat, asynchronous Gemini ball commentary & innings highlights, and strictly grounded "Ask the Match" Q&A.

---

## 1. Architecture Overview

```
┌───────────────────────────┐        HTTPS / REST        ┌──────────────────────────────────┐
│  Next.js App Router (UI)  │ ─────────────────────────► │  Express Modular Monolith        │
│  Tailwind · TanStackQuery │                            │  Auth · Matches · Predictions    │
│  Zustand · PWA / SW       │ ◄──── WSS /ws?since=seq ── │  Chat · Ask AI · Native `ws` Hub │
└───────────────────────────┘                            └──────┬─────────────┬─────────────┘
                                                                │             │
                                            ┌───────────────────▼──┐       ┌──▼──────────────────┐
                                            │ PostgreSQL (Prisma)  │       │ Redis (Optional)    │
                                            │ • Users & Roles      │       │ • Pub/Sub Fan-out   │
                                            │ • Matches & Innings  │       │ • Simulator Lock    │
                                            │ • Sequenced Balls    │       │ • Chat Rate Limit   │
                                            │ • Predictions & Chat │       │ • BullMQ AI Queue   │
                                            └──────────────────────┘       └──────────┬──────────┘
                                                                                      │
                                                                           ┌──────────▼──────────┐
                                                                           │ Google Gemini API   │
                                                                           │ (@google/genai)     │
                                                                           │ • Ball Commentary   │
                                                                           │ • Innings Summary   │
                                                                           │ • Chat Moderation   │
                                                                           │ • Grounded Match QA │
                                                                           └─────────────────────┘
```

### Key Design Decisions
- **Race-Free Reconnect Replay (`/ws?matchId=<id>&since=<seq>`)**:
  1. Register client socket in `REPLAYING` state with an event buffer before querying DB.
  2. Read authoritative `watermarkSeq` (`match.lastSeq`).
  3. Query PostgreSQL for all balls where `since < seq <= watermarkSeq` ordered by `seq ASC`.
  4. Live balls arriving during replay (`seq > watermarkSeq`) are buffered rather than dropped or sent out-of-order.
  5. Replay missed DB balls in order, flush buffered live balls with `seq > lastSentSeq`, then switch to `LIVE` delivery.
- **Monotonic Sequence Numbers Across Forever-Looping `demo`**:
  When Innings 2 ends on `demo`, the simulator increments `match.currentCycle` and starts a fresh T10 cycle while keeping `Ball.seq` strictly increasing forever so reconnecting clients never collide with old sequence numbers.
- **Grounded AI & Fail-Closed Moderation**:
  - `POST /api/matches/:id/ask` computes all totals, batting/bowling tables, run rates, and over summaries in PostgreSQL/TypeScript first, passing only verified JSON to Gemini (`temperature: 0`). Questions outside available match data are refused.
  - `POST /api/matches/:id/chat` uses fail-closed Gemini moderation (returns `422` for abuse, `503` if Gemini is unavailable or unconfigured).

---

## 2. API Contract

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/health` | Public | Returns `{ "status": "ok" }` |
| `POST` | `/api/auth/signup` | Public | `{ email, password, name }` → `{ token, user }` (`FAN`) |
| `POST` | `/api/auth/login` | Public | `{ email, password }` → `{ token, user }` |
| `GET` | `/api/auth/me` | Bearer | Current user profile |
| `GET` | `/api/matches` | Public | List matches with live score summary |
| `GET` | `/api/matches/:id` | Public | Match details, innings, scorecard, prediction state, recent balls |
| `GET` | `/api/matches/:id/balls?since=<seq>` | Public | Returns `{ balls: [...] }` with `seq > since` ascending |
| `POST` | `/api/matches/:id/predictions` | Bearer | `{ innings, over, bucket: "0-5" \| "6-10" \| "11+" }` (`409` if locked/duplicate) |
| `GET` | `/api/matches/:id/predictions/me` | Bearer | Current user's predictions for active cycle |
| `GET` | `/api/matches/:id/leaderboard` | Optional | Deterministic ranking (`10` exact, `3` adjacent, `0` miss) |
| `GET` | `/api/matches/:id/chat` | Public | Recent fan chat history |
| `POST` | `/api/matches/:id/chat` | Bearer | `{ text }` (5 msg / 10s rate limit → `429`; moderation block → `422`) |
| `POST` | `/api/matches/:id/ask` | Optional | `{ question }` → `{ answer, supported, grounded }` |
| `POST` | `/api/matches/:id/simulate` | `ADMIN` | `{ action?: "ball" \| "start" \| "stop" \| "reset" }` |
| `WS` | `/ws?matchId=<id>&since=<seq>` | Optional/JWT | Streams `{ type: "ball", seq, matchId, ball }` + commentary, chat, leaderboard, summary |

---

## 3. Environment Variables

| Variable | Where Used | Required | Description |
|---|---|---|---|
| `NODE_ENV` | Backend | Yes | `development` or `production` |
| `PORT` | Backend | Yes | HTTP + WebSocket port (default `5000`) |
| `FRONTEND_URL` | Backend | Yes | Allowed CORS origin(s), comma-separated |
| `DATABASE_URL` | Backend / Prisma | Yes | PostgreSQL connection string (Neon / Supabase / Docker) |
| `JWT_SECRET` | Backend | Yes | Secret for signing Bearer JWTs |
| `JWT_EXPIRES_IN` | Backend | No | JWT expiry (default `7d`) |
| `GEMINI_API_KEY` | Backend | For AI | Google Gemini API key (`@google/genai`) |
| `GEMINI_MODEL` | Backend | No | Default `gemini-2.5-flash` (with automatic fallback) |
| `REDIS_URL` | Backend | Optional | Enables Pub/Sub fan-out, simulator lock, Redis rate limit, BullMQ |
| `SIMULATOR_ENABLED` | Backend | No | Auto-start `demo` simulator (`true`) |
| `SIMULATOR_INTERVAL_MS` | Backend | No | Delivery interval in ms (default `3000`) |
| `SIMULATOR_MATCH_ID` | Backend | No | Match ID for continuous simulator (`demo`) |
| `WS_REQUIRE_AUTH` | Backend | No | Set `true` to require JWT on `/ws`; `false` allows public viewing while rejecting invalid tokens |
| `ADMIN_EMAIL` | Backend Seed/CLI | No | Email promoted to `ADMIN` during seed / `admin:promote` |
| `NEXT_PUBLIC_API_URL` | Frontend | Yes | Backend REST base URL (`http://localhost:5000`) |
| `NEXT_PUBLIC_WS_URL` | Frontend | Yes | Backend WebSocket base URL (`ws://localhost:5000`) |

---

## 4. Local Setup Commands

### 1) Start PostgreSQL & Redis (optional Redis)
```bash
docker compose up -d
```
*(Or supply your Neon/Supabase `DATABASE_URL` and Upstash `REDIS_URL` in `backend/.env`.)*

### 2) Install dependencies & generate Prisma client
```bash
pnpm install
pnpm prisma:generate
```

### 3) Push / migrate database & seed `demo` match
```bash
pnpm prisma:push
pnpm seed
```

### 4) Run backend & frontend
```bash
# Terminal 1
pnpm dev:backend

# Terminal 2
pnpm dev:frontend
```

### 5) Promote an Admin User
1. Sign up via the UI (`/signup`) or `POST /api/auth/signup`.
2. Run:
   ```bash
   pnpm admin:promote you@example.com
   ```

---

## 5. Deployment Guide

- **PostgreSQL (Neon / Supabase)**: Create database, copy pooled/direct `DATABASE_URL`, run `pnpm --filter @krikbuzz/backend prisma:deploy` and `pnpm --filter @krikbuzz/backend seed`.
- **Redis (Upstash / Railway)**: Copy `REDIS_URL` (`rediss://...` for Upstash TLS). Enables 2-instance horizontal WebSocket scaling via Pub/Sub and distributed simulator locking.
- **Backend (Render / Railway)**: Use the included `render.yaml` (or deploy `backend/` with build `pnpm install && pnpm prisma:generate && pnpm build` and start `pnpm start`). Set `FRONTEND_URL` to your Vercel URL.
- **Frontend (Vercel)**: Import repo with Root Directory set to `frontend`, set `NEXT_PUBLIC_API_URL` (`https://...`) and `NEXT_PUBLIC_WS_URL` (`wss://...`).

---

## 6. Scaling Note (At 100,000 Fans)
- **First bottleneck**: Single Node.js WebSocket process memory/file descriptors and outbound JSON serialization CPU when fanning out every ball to 100k sockets, plus PostgreSQL read pressure if 100k reconnecting clients hit `GET /balls` or replay concurrently after a brief disconnect.
- **Mitigations**: Shard WebSocket connections across horizontally scaled instances behind sticky-session load balancers via Redis Pub/Sub (already wired), cache recent `demo` balls in Redis (`ZSET`/ring buffer) to offload reconnect replays from Postgres, and pre-serialize the `ball` JSON string once per broadcast instead of per client.
