import Redis from 'ioredis';
import { env, isRedisConfigured } from '../config/env';
import { logger } from '../config/logger';

let commandClient: Redis | null = null;
let pubClient: Redis | null = null;
let subClient: Redis | null = null;
let bullConnection: Redis | null = null;

function createRedisInstance(name: string, forBullMQ = false): Redis {
  const client = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: forBullMQ ? null : 3,
    enableReadyCheck: true,
    lazyConnect: false,
    retryStrategy: (times) => Math.min(times * 250, 3000),
  });

  client.on('connect', () => {
    logger.info(`Redis (${name}) connected`);
  });

  client.on('error', (err) => {
    logger.error(`Redis (${name}) error`, { error: err.message });
  });

  return client;
}

export function initRedis(): {
  commandClient: Redis | null;
  pubClient: Redis | null;
  subClient: Redis | null;
} {
  if (!isRedisConfigured()) {
    logger.warn('REDIS_URL not set; running in single-instance in-memory mode');
    return { commandClient: null, pubClient: null, subClient: null };
  }

  if (!commandClient) {
    commandClient = createRedisInstance('commands');
  }
  if (!pubClient) {
    pubClient = createRedisInstance('pubsub-pub');
  }
  if (!subClient) {
    subClient = createRedisInstance('pubsub-sub');
  }

  return { commandClient, pubClient, subClient };
}

export function getRedisCommandClient(): Redis | null {
  return commandClient;
}

export function getRedisPubClient(): Redis | null {
  return pubClient;
}

export function getRedisSubClient(): Redis | null {
  return subClient;
}

export function getBullMQConnection(): Redis | null {
  if (!isRedisConfigured()) {
    return null;
  }
  if (!bullConnection) {
    bullConnection = createRedisInstance('bullmq', true);
  }
  return bullConnection;
}

export async function closeRedis(): Promise<void> {
  const clients = [commandClient, pubClient, subClient, bullConnection].filter(
    (c): c is Redis => c !== null,
  );
  await Promise.allSettled(clients.map((c) => c.quit()));
  commandClient = null;
  pubClient = null;
  subClient = null;
  bullConnection = null;
}
