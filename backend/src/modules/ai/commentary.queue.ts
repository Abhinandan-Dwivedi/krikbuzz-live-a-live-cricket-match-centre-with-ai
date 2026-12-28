import { Job, Queue, Worker } from 'bullmq';
import { env, isGeminiConfigured } from '../../config/env';
import { logger } from '../../config/logger';
import { getBullMQConnection } from '../../lib/redis';
import { isMatchRecentlyViewed } from '../matches/matchActivity';
import { getConnectedClientCount } from '../ws/ws.server';
import { SerializedBall } from '../ws/ws.types';
import {
  generateAndPersistBallCommentary,
  generateAndPersistInningsSummary,
  markBallCommentaryFailed,
  markBallCommentaryUnavailable,
} from './commentary.service';
import { hasAvailableCommentaryModel } from './gemini.client';

interface BallCommentaryJobData {
  kind: 'ball_commentary';
  ball: SerializedBall;
  version: number;
}

interface InningsSummaryJobData {
  kind: 'innings_summary';
  matchId: string;
  cycle: number;
  inningsNumber: number;
}

type AiJobData = BallCommentaryJobData | InningsSummaryJobData;

const QUEUE_NAME = 'krikbuzz-ai-jobs';
let aiQueue: Queue<AiJobData> | null = null;
let aiWorker: Worker<AiJobData> | null = null;

async function processAiJob(data: AiJobData): Promise<void> {
  if (data.kind === 'ball_commentary') {
    const ageMs = Date.now() - Date.parse(data.ball.createdAt);
    if (Number.isFinite(ageMs) && ageMs > 30_000) {
      await markBallCommentaryFailed(data.ball.id, data.version).catch(() => {});
      return;
    }
    await generateAndPersistBallCommentary(data.ball, data.version);
    return;
  }
  await generateAndPersistInningsSummary(data.matchId, data.cycle, data.inningsNumber);
}

export function initAiQueue(): void {
  const connection = getBullMQConnection();
  if (!connection) {
    logger.info('BullMQ disabled (no REDIS_URL); AI jobs will run asynchronously in-process');
    return;
  }

  if (!aiQueue) {
    aiQueue = new Queue<AiJobData>(QUEUE_NAME, {
      connection,
      defaultJobOptions: {
        attempts: 2,
        backoff: {
          type: 'fixed',
          delay: 5000,
        },
        removeOnComplete: 50,
        removeOnFail: 50,
      },
    });
  }

  if (!aiWorker) {
    aiWorker = new Worker<AiJobData>(
      QUEUE_NAME,
      async (job: Job<AiJobData>) => {
        await processAiJob(job.data);
      },
      {
        connection,
        concurrency: 2,
      },
    );

    aiWorker.on('failed', async (job, err) => {
      logger.warn('AI background job failed', {
        jobId: job?.id,
        attemptsMade: job?.attemptsMade,
        error: err.message,
      });

      if (job && job.data.kind === 'ball_commentary' && job.attemptsMade >= (job.opts.attempts ?? 2)) {
        await markBallCommentaryFailed(job.data.ball.id, job.data.version).catch(() => {});
      }
    });
  }
}

export function enqueueBallCommentary(ball: SerializedBall, version = 0): void {
  const isMatchActive =
    env.AI_COMMENTARY_MODE === 'always' ||
    getConnectedClientCount(ball.matchId) > 0 ||
    isMatchRecentlyViewed(ball.matchId);

  if (!isGeminiConfigured() || !isMatchActive || !hasAvailableCommentaryModel()) {
    setImmediate(() => {
      void markBallCommentaryUnavailable(ball.id, version).catch(() => {});
    });
    return;
  }

  if (aiQueue) {
    void aiQueue
      .add(`ball-${ball.matchId}-${ball.seq}`, {
        kind: 'ball_commentary',
        ball,
        version,
      })
      .catch((err) => {
        logger.error('Failed to enqueue commentary job', {
          ballId: ball.id,
          error: err instanceof Error ? err.message : String(err),
        });
      });
    return;
  }

  // Non-blocking in-process async execution when Redis is not configured
  setImmediate(() => {
    void generateAndPersistBallCommentary(ball, version).catch(async (err) => {
      logger.warn('In-process commentary job failed', {
        ballId: ball.id,
        error: err instanceof Error ? err.message : String(err),
      });
      await markBallCommentaryFailed(ball.id, version).catch(() => {});
    });
  });
}

export function enqueueInningsSummary(matchId: string, cycle: number, inningsNumber: number): void {
  if (aiQueue) {
    void aiQueue
      .add(`summary-${matchId}-${cycle}-${inningsNumber}`, {
        kind: 'innings_summary',
        matchId,
        cycle,
        inningsNumber,
      })
      .catch((err) => {
        logger.error('Failed to enqueue innings summary job', {
          matchId,
          error: err instanceof Error ? err.message : String(err),
        });
      });
    return;
  }

  setImmediate(() => {
    void generateAndPersistInningsSummary(matchId, cycle, inningsNumber).catch((err) => {
      logger.warn('In-process innings summary failed', {
        matchId,
        error: err instanceof Error ? err.message : String(err),
      });
    });
  });
}

export async function closeAiQueue(): Promise<void> {
  if (aiWorker) {
    await aiWorker.close();
    aiWorker = null;
  }
  if (aiQueue) {
    await aiQueue.close();
    aiQueue = null;
  }
}
