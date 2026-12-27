import http from 'http';
import { createApp } from './app';
import { env, isGeminiConfigured, isRedisConfigured } from './config/env';
import { logger } from './config/logger';
import { prisma } from './lib/prisma';
import { closeRedis, initRedis } from './lib/redis';
import { closeAiQueue, initAiQueue } from './modules/ai/commentary.queue';
import { startSimulator, stopSimulator } from './modules/matches/simulator.service';
import { closeWebSocketServer, initWebSocketServer } from './modules/ws/ws.server';

async function bootstrap(): Promise<void> {
  // Initialize Redis (gracefully skips if REDIS_URL is unset)
  initRedis();

  // Initialize BullMQ AI queue & worker (gracefully runs in-process if Redis unset)
  initAiQueue();

  const app = createApp();
  const server = http.createServer(app);

  // Attach native WebSocket server at /ws
  initWebSocketServer(server);

  server.listen(env.PORT, () => {
    logger.info('Krikbuzz Live backend listening', {
      port: env.PORT,
      env: env.NODE_ENV,
      redisConfigured: isRedisConfigured(),
      geminiConfigured: isGeminiConfigured(),
      simulatorEnabled: env.SIMULATOR_ENABLED,
    });
  });

  // Start always-live demo match simulator
  await startSimulator();

  const shutdown = async (signal: string): Promise<void> => {
    logger.info(`Received ${signal}, shutting down gracefully`);
    stopSimulator();
    await closeWebSocketServer();
    await closeAiQueue();
    await closeRedis();
    await prisma.$disconnect();
    server.close(() => {
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  logger.error('Fatal startup error', {
    error: err instanceof Error ? err.message : String(err),
  });
  process.exit(1);
});
