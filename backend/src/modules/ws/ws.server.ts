import http from 'http';
import { URL } from 'url';
import WebSocket, { WebSocketServer } from 'ws';
import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { JwtUserPayload, verifyAuthToken } from '../../lib/jwt';
import { prisma } from '../../lib/prisma';
import { getRedisPubClient, getRedisSubClient } from '../../lib/redis';
import { extractBearerToken } from '../../middleware/auth';
import { touchMatchActivity } from '../matches/matchActivity';
import { serializeBall } from '../matches/matches.service';
import { WsBallEvent, WsOutboundEvent } from './ws.types';

const REDIS_EVENTS_CHANNEL = 'krikbuzz:match:events';

interface ClientSession {
  ws: WebSocket;
  matchId: string;
  user: JwtUserPayload | null;
  state: 'REPLAYING' | 'LIVE';
  lastSentSeq: number;
  buffer: WsBallEvent[];
  isAlive: boolean;
}

const subscriptions = new Map<string, Set<ClientSession>>();
let wss: WebSocketServer | null = null;
let heartbeatTimer: NodeJS.Timeout | null = null;
let redisSubscribed = false;

function addClientToMatch(matchId: string, client: ClientSession): void {
  let set = subscriptions.get(matchId);
  if (!set) {
    set = new Set();
    subscriptions.set(matchId, set);
  }
  set.add(client);
}

function removeClientFromMatch(client: ClientSession): void {
  const set = subscriptions.get(client.matchId);
  if (!set) {
    return;
  }
  set.delete(client);
  if (set.size === 0) {
    subscriptions.delete(client.matchId);
  }
}

function safeSend(ws: WebSocket, payload: WsOutboundEvent): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function dispatchLocalEvent(event: WsOutboundEvent): void {
  const clients = subscriptions.get(event.matchId);
  if (!clients || clients.size === 0) {
    return;
  }

  for (const client of clients) {
    if (client.ws.readyState !== WebSocket.OPEN) {
      continue;
    }

    if (event.type === 'ball') {
      if (client.state === 'REPLAYING') {
        client.buffer.push(event);
        continue;
      }
      if (event.seq <= client.lastSentSeq) {
        continue;
      }
      client.lastSentSeq = event.seq;
      safeSend(client.ws, event);
      continue;
    }

    // Commentary, chat, leaderboard_update, innings_summary go straight to open clients
    safeSend(client.ws, event);
  }
}

export async function publishMatchEvent(event: WsOutboundEvent): Promise<void> {
  const pubClient = getRedisPubClient();
  if (pubClient) {
    try {
      await pubClient.publish(REDIS_EVENTS_CHANNEL, JSON.stringify(event));
      return;
    } catch (err) {
      logger.error('Failed to publish event to Redis; falling back to local dispatch', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  dispatchLocalEvent(event);
}

async function runReplayProtocol(client: ClientSession, sinceSeq: number): Promise<void> {
  try {
    // Step 2: Capture authoritative sequence watermark after registration
    const match = await prisma.match.findUnique({
      where: { id: client.matchId },
      select: { lastSeq: true },
    });

    if (!match) {
      client.ws.close(4004, 'Match not found');
      return;
    }

    const watermarkSeq = match.lastSeq;

    // Step 3: Fetch missed balls up to watermark in strictly ascending seq order
    const missedBalls =
      watermarkSeq > sinceSeq
        ? await prisma.ball.findMany({
            where: {
              matchId: client.matchId,
              seq: {
                gt: sinceSeq,
                lte: watermarkSeq,
              },
            },
            orderBy: { seq: 'asc' },
          })
        : [];

    if (client.ws.readyState !== WebSocket.OPEN) {
      return;
    }

    // Step 5: Send replayed balls in order
    for (const ballRow of missedBalls) {
      if (ballRow.seq <= client.lastSentSeq) {
        continue;
      }
      const ballEvent: WsBallEvent = {
        type: 'ball',
        seq: ballRow.seq,
        matchId: client.matchId,
        ball: serializeBall(ballRow),
      };
      client.lastSentSeq = ballRow.seq;
      safeSend(client.ws, ballEvent);
    }

    // Step 6: Flush live events buffered during replay in seq order, deduplicating <= lastSentSeq
    client.buffer.sort((a, b) => a.seq - b.seq);
    for (const bufferedEvent of client.buffer) {
      if (bufferedEvent.seq <= client.lastSentSeq) {
        continue;
      }
      client.lastSentSeq = bufferedEvent.seq;
      safeSend(client.ws, bufferedEvent);
    }
    client.buffer = [];

    // Step 7: Transition to live delivery
    client.state = 'LIVE';
  } catch (err) {
    logger.error('Error during WebSocket replay protocol', {
      matchId: client.matchId,
      sinceSeq,
      error: err instanceof Error ? err.message : String(err),
    });
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.close(1011, 'Replay failed');
    }
  }
}

function parseAuthFromUpgradeRequest(req: http.IncomingMessage, url: URL): {
  valid: boolean;
  user: JwtUserPayload | null;
  reason?: string;
} {
  const headerToken = extractBearerToken(req.headers.authorization);
  const queryToken = url.searchParams.get('token')?.trim() || null;
  const rawToken = headerToken || queryToken;

  if (!rawToken) {
    if (env.WS_REQUIRE_AUTH) {
      return { valid: false, user: null, reason: 'Authentication token required' };
    }
    return { valid: true, user: null };
  }

  try {
    const user = verifyAuthToken(rawToken);
    return { valid: true, user };
  } catch {
    return { valid: false, user: null, reason: 'Invalid or expired authentication token' };
  }
}

export function initWebSocketServer(server: http.Server): WebSocketServer {
  if (wss) {
    return wss;
  }

  wss = new WebSocketServer({ noServer: true });

  const subClient = getRedisSubClient();
  if (subClient && !redisSubscribed) {
    redisSubscribed = true;
    subClient
      .subscribe(REDIS_EVENTS_CHANNEL)
      .then(() => {
        logger.info('Subscribed to Redis WebSocket pub/sub channel', { channel: REDIS_EVENTS_CHANNEL });
      })
      .catch((err) => {
        logger.error('Failed to subscribe to Redis pub/sub channel', {
          error: err instanceof Error ? err.message : String(err),
        });
      });

    subClient.on('message', (channel, message) => {
      if (channel !== REDIS_EVENTS_CHANNEL) {
        return;
      }
      try {
        const event = JSON.parse(message) as WsOutboundEvent;
        if (event && typeof event.matchId === 'string') {
          dispatchLocalEvent(event);
        }
      } catch (err) {
        logger.warn('Malformed Redis pub/sub payload ignored', {
          error: err instanceof Error ? err.message : String(err),
        });
      }
    });
  }

  server.on('upgrade', async (req, socket, head) => {
    try {
      const requestUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      if (requestUrl.pathname !== '/ws') {
        socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
        socket.destroy();
        return;
      }

      const authResult = parseAuthFromUpgradeRequest(req, requestUrl);
      if (!authResult.valid) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }

      const matchId = requestUrl.searchParams.get('matchId')?.trim() || '';
      if (!matchId) {
        socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
        socket.destroy();
        return;
      }

      const sinceRaw = requestUrl.searchParams.get('since') ?? '0';
      const parsedSince = Number(sinceRaw);
      const sinceSeq = Number.isFinite(parsedSince) && parsedSince >= 0 ? Math.floor(parsedSince) : 0;

      const matchExists = await prisma.match.findUnique({
        where: { id: matchId },
        select: { id: true },
      });

      if (!matchExists) {
        socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
        socket.destroy();
        return;
      }

      wss!.handleUpgrade(req, socket, head, (ws) => {
        const client: ClientSession = {
          ws,
          matchId,
          user: authResult.user,
          state: 'REPLAYING',
          lastSentSeq: sinceSeq,
          buffer: [],
          isAlive: true,
        };

        // Step 1: Register before querying DB so zero live balls are missed
        addClientToMatch(matchId, client);
        touchMatchActivity(matchId);

        ws.on('pong', () => {
          client.isAlive = true;
        });

        ws.on('message', (raw) => {
          try {
            const parsed = JSON.parse(raw.toString()) as { type?: string };
            if (parsed.type === 'ping' && ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'pong', timestamp: Date.now() }));
            }
          } catch {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'error', error: 'Malformed JSON message' }));
            }
          }
        });

        ws.on('close', () => {
          removeClientFromMatch(client);
        });

        ws.on('error', () => {
          removeClientFromMatch(client);
        });

        void runReplayProtocol(client, sinceSeq);
      });
    } catch (err) {
      logger.error('WebSocket upgrade failure', {
        error: err instanceof Error ? err.message : String(err),
      });
      socket.destroy();
    }
  });

  heartbeatTimer = setInterval(() => {
    for (const clients of subscriptions.values()) {
      for (const client of clients) {
        if (!client.isAlive) {
          removeClientFromMatch(client);
          client.ws.terminate();
          continue;
        }
        client.isAlive = false;
        if (client.ws.readyState === WebSocket.OPEN) {
          client.ws.ping();
        }
      }
    }
  }, 30000);

  return wss;
}

export function getConnectedClientCount(matchId?: string): number {
  if (matchId) {
    return subscriptions.get(matchId)?.size ?? 0;
  }
  let total = 0;
  for (const set of subscriptions.values()) {
    total += set.size;
  }
  return total;
}

export async function closeWebSocketServer(): Promise<void> {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  if (wss) {
    for (const clients of subscriptions.values()) {
      for (const client of clients) {
        client.ws.close(1001, 'Server shutting down');
      }
    }
    subscriptions.clear();
    await new Promise<void>((resolve) => {
      wss!.close(() => resolve());
    });
    wss = null;
  }
}
