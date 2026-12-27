import { prisma } from '../../lib/prisma';
import { getRedisCommandClient } from '../../lib/redis';
import { logger } from '../../config/logger';
import { AppError } from '../../middleware/errorHandler';
import { moderateChatMessage } from '../ai/moderation.service';
import { publishMatchEvent } from '../ws/ws.server';

const RATE_LIMIT_MAX = 5;
const RATE_LIMIT_WINDOW_MS = 10_000;

// In-memory sliding window fallback for single-instance local dev without Redis
const memoryRateWindows = new Map<string, number[]>();

async function enforceChatRateLimit(userId: string): Promise<void> {
  const redis = getRedisCommandClient();
  const now = Date.now();
  const windowStart = now - RATE_LIMIT_WINDOW_MS;

  if (redis) {
    const key = `krikbuzz:ratelimit:chat:${userId}`;
    const member = `${now}-${Math.random().toString(36).slice(2, 8)}`;

    try {
      await redis.zremrangebyscore(key, 0, windowStart);
      const count = await redis.zcard(key);
      if (count >= RATE_LIMIT_MAX) {
        throw new AppError(
          429,
          'Rate limit exceeded: maximum 5 chat messages per 10 seconds.',
          'RATE_LIMIT_EXCEEDED',
        );
      }
      await redis.zadd(key, now, member);
      await redis.pexpire(key, RATE_LIMIT_WINDOW_MS);
      return;
    } catch (err) {
      if (err instanceof AppError) {
        throw err;
      }
      logger.warn('Redis chat rate limiter error; falling back to memory', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const timestamps = (memoryRateWindows.get(userId) ?? []).filter((ts) => ts > windowStart);
  if (timestamps.length >= RATE_LIMIT_MAX) {
    memoryRateWindows.set(userId, timestamps);
    throw new AppError(
      429,
      'Rate limit exceeded: maximum 5 chat messages per 10 seconds.',
      'RATE_LIMIT_EXCEEDED',
    );
  }
  timestamps.push(now);
  memoryRateWindows.set(userId, timestamps);
}

export async function getMatchChatHistory(matchId: string, limit = 50) {
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    select: { id: true },
  });

  if (!match) {
    throw new AppError(404, `Match '${matchId}' not found`, 'MATCH_NOT_FOUND');
  }

  const messages = await prisma.chatMessage.findMany({
    where: { matchId },
    include: {
      user: {
        select: { id: true, name: true },
      },
    },
    orderBy: { createdAt: 'desc' },
    take: limit,
  });

  return messages.reverse().map((m) => ({
    id: m.id,
    matchId: m.matchId,
    userId: m.userId,
    username: m.user.name,
    text: m.text,
    createdAt: m.createdAt.toISOString(),
  }));
}

export async function postChatMessage(matchId: string, userId: string, text: string) {
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    select: { id: true },
  });

  if (!match) {
    throw new AppError(404, `Match '${matchId}' not found`, 'MATCH_NOT_FOUND');
  }

  // 1. Sliding-window rate limit (5 messages per 10 seconds)
  await enforceChatRateLimit(userId);

  // 2. Fail-closed AI moderation
  const verdict = await moderateChatMessage(text);
  if (!verdict.allowed) {
    throw new AppError(
      422,
      verdict.reason || 'Message rejected by chat moderation policy',
      'MODERATION_REJECTED',
      { category: verdict.category },
    );
  }

  // 3. Persist accepted message
  const created = await prisma.chatMessage.create({
    data: {
      matchId,
      userId,
      text,
    },
    include: {
      user: {
        select: { id: true, name: true },
      },
    },
  });

  const serialized = {
    id: created.id,
    matchId: created.matchId,
    userId: created.userId,
    username: created.user.name,
    text: created.text,
    createdAt: created.createdAt.toISOString(),
  };

  // 4. Broadcast over WebSocket hub
  await publishMatchEvent({
    type: 'chat',
    matchId,
    message: serialized,
  });

  return serialized;
}
