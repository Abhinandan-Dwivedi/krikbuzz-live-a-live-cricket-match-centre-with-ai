import { MatchStatus, Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { logger } from '../../config/logger';
import { AppError } from '../../middleware/errorHandler';
import { publishMatchEvent } from '../ws/ws.server';
import {
  BucketLabel,
  fromPrismaBucket,
  runsToBucket,
  scoreBucketPrediction,
  toPrismaBucket,
} from './predictions.schema';

export interface SerializedPrediction {
  id: string;
  matchId: string;
  cycle: number;
  innings: number;
  over: number;
  bucket: BucketLabel;
  points: number | null;
  actualRuns: number | null;
  actualBucket: BucketLabel | null;
  isCorrect: boolean | null;
  scoredAt: string | null;
  createdAt: string;
}

function serializePrediction(p: {
  id: string;
  matchId: string;
  cycle: number;
  innings: number;
  over: number;
  bucket: Prisma.PredictionGetPayload<object>['bucket'];
  points: number | null;
  actualRuns: number | null;
  actualBucket: Prisma.PredictionGetPayload<object>['actualBucket'];
  isCorrect: boolean | null;
  scoredAt: Date | null;
  createdAt: Date;
}): SerializedPrediction {
  return {
    id: p.id,
    matchId: p.matchId,
    cycle: p.cycle,
    innings: p.innings,
    over: p.over,
    bucket: fromPrismaBucket(p.bucket),
    points: p.points,
    actualRuns: p.actualRuns,
    actualBucket: p.actualBucket ? fromPrismaBucket(p.actualBucket) : null,
    isCorrect: p.isCorrect,
    scoredAt: p.scoredAt ? p.scoredAt.toISOString() : null,
    createdAt: p.createdAt.toISOString(),
  };
}

export async function createPrediction(
  matchId: string,
  userId: string,
  input: { innings: number; over: number; bucket: BucketLabel },
): Promise<SerializedPrediction> {
  const prediction = await prisma.$transaction(
    async (tx) => {
      const match = await tx.match.findUnique({ where: { id: matchId } });
      if (!match) {
        throw new AppError(404, `Match '${matchId}' not found`, 'MATCH_NOT_FOUND');
      }

      if (input.over < 1 || input.over > match.maxOvers) {
        throw new AppError(
          400,
          `Over must be between 1 and ${match.maxOvers} for this match`,
          'INVALID_OVER',
        );
      }

      if (match.status === MatchStatus.COMPLETED) {
        throw new AppError(409, 'Match is already completed; predictions are locked', 'PREDICTION_LOCKED');
      }

      if (input.innings < match.currentInnings) {
        throw new AppError(
          409,
          `Innings ${input.innings} has already completed; predictions are locked`,
          'PREDICTION_LOCKED',
        );
      }

      if (input.innings === match.currentInnings) {
        const inningsRow = await tx.innings.findUnique({
          where: {
            matchId_cycle_inningsNumber: {
              matchId,
              cycle: match.currentCycle,
              inningsNumber: input.innings,
            },
          },
        });

        if (inningsRow?.completed) {
          throw new AppError(409, `Innings ${input.innings} is already completed`, 'PREDICTION_LOCKED');
        }

        const completedOvers = inningsRow ? Math.floor(inningsRow.legalBalls / 6) : 0;
        if (input.over <= completedOvers) {
          throw new AppError(
            409,
            `Over ${input.over} has already completed; predictions are locked`,
            'PREDICTION_LOCKED',
          );
        }

        // Check authoritative persisted balls for the target over (including wides/no-balls)
        const ballsInTargetOver = await tx.ball.count({
          where: {
            matchId,
            cycle: match.currentCycle,
            innings: input.innings,
            over: input.over,
          },
        });

        if (ballsInTargetOver > 0) {
          throw new AppError(
            409,
            `Over ${input.over} has already started; predictions are locked`,
            'PREDICTION_LOCKED',
          );
        }
      }

      try {
        return await tx.prediction.create({
          data: {
            matchId,
            cycle: match.currentCycle,
            userId,
            innings: input.innings,
            over: input.over,
            bucket: toPrismaBucket(input.bucket),
          },
        });
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          throw new AppError(
            409,
            `You already submitted a prediction for Innings ${input.innings}, Over ${input.over}`,
            'DUPLICATE_PREDICTION',
          );
        }
        throw err;
      }
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 15000, maxWait: 10000 },
  );

  return serializePrediction(prediction);
}

export async function getUserPredictions(matchId: string, userId: string): Promise<SerializedPrediction[]> {
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    select: { id: true, currentCycle: true },
  });

  if (!match) {
    throw new AppError(404, `Match '${matchId}' not found`, 'MATCH_NOT_FOUND');
  }

  const rows = await prisma.prediction.findMany({
    where: {
      matchId,
      cycle: match.currentCycle,
      userId,
    },
    orderBy: [{ innings: 'asc' }, { over: 'asc' }],
  });

  return rows.map(serializePrediction);
}

export async function scoreCompletedOver(
  matchId: string,
  cycle: number,
  innings: number,
  over: number,
): Promise<void> {
  const result = await prisma.$transaction(async (tx) => {
    const unscored = await tx.prediction.findMany({
      where: {
        matchId,
        cycle,
        innings,
        over,
        scoredAt: null,
      },
    });

    const overBalls = await tx.ball.findMany({
      where: {
        matchId,
        cycle,
        innings,
        over,
      },
      select: { totalRuns: true },
    });

    if (overBalls.length === 0) {
      return null;
    }

    const actualRuns = overBalls.reduce((sum, b) => sum + b.totalRuns, 0);
    const actualBucket = runsToBucket(actualRuns);
    const now = new Date();

    let scoredCount = 0;
    for (const pred of unscored) {
      const { points, isCorrect } = scoreBucketPrediction(pred.bucket, actualBucket);
      const updated = await tx.prediction.updateMany({
        where: {
          id: pred.id,
          scoredAt: null,
        },
        data: {
          points,
          actualRuns,
          actualBucket,
          isCorrect,
          scoredAt: now,
        },
      });
      scoredCount += updated.count;
    }

    return { actualRuns, actualBucket, scoredCount };
  }, { timeout: 15000, maxWait: 10000 });

  if (!result) {
    return;
  }

  logger.info('Scored over predictions', {
    matchId,
    cycle,
    innings,
    over,
    actualRuns: result.actualRuns,
    actualBucket: fromPrismaBucket(result.actualBucket),
    scoredCount: result.scoredCount,
  });

  await publishMatchEvent({
    type: 'leaderboard_update',
    matchId,
    innings,
    over,
    actualRuns: result.actualRuns,
    actualBucket: fromPrismaBucket(result.actualBucket),
  });
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  username: string;
  totalPoints: number;
  correctPredictions: number;
  totalPredictions: number;
}

export async function getMatchLeaderboard(matchId: string, currentUserId?: string): Promise<{
  leaderboard: LeaderboardEntry[];
  currentUserEntry: LeaderboardEntry | null;
}> {
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    select: { id: true },
  });

  if (!match) {
    throw new AppError(404, `Match '${matchId}' not found`, 'MATCH_NOT_FOUND');
  }

  const predictions = await prisma.prediction.findMany({
    where: { matchId },
    include: {
      user: {
        select: { id: true, name: true },
      },
    },
  });

  const statsMap = new Map<
    string,
    {
      userId: string;
      username: string;
      totalPoints: number;
      correctPredictions: number;
      totalPredictions: number;
      earliestCreatedAt: number;
    }
  >();

  for (const pred of predictions) {
    const existing = statsMap.get(pred.userId) ?? {
      userId: pred.userId,
      username: pred.user.name,
      totalPoints: 0,
      correctPredictions: 0,
      totalPredictions: 0,
      earliestCreatedAt: pred.createdAt.getTime(),
    };

    existing.totalPredictions += 1;
    if (pred.scoredAt !== null) {
      existing.totalPoints += pred.points ?? 0;
      if (pred.isCorrect) {
        existing.correctPredictions += 1;
      }
    }
    if (pred.createdAt.getTime() < existing.earliestCreatedAt) {
      existing.earliestCreatedAt = pred.createdAt.getTime();
    }
    statsMap.set(pred.userId, existing);
  }

  const sorted = Array.from(statsMap.values()).sort((a, b) => {
    if (b.totalPoints !== a.totalPoints) {
      return b.totalPoints - a.totalPoints;
    }
    if (b.correctPredictions !== a.correctPredictions) {
      return b.correctPredictions - a.correctPredictions;
    }
    if (a.totalPredictions !== b.totalPredictions) {
      return a.totalPredictions - b.totalPredictions;
    }
    if (a.earliestCreatedAt !== b.earliestCreatedAt) {
      return a.earliestCreatedAt - b.earliestCreatedAt;
    }
    return a.username.localeCompare(b.username);
  });

  const leaderboard: LeaderboardEntry[] = sorted.map((entry, idx) => ({
    rank: idx + 1,
    userId: entry.userId,
    username: entry.username,
    totalPoints: entry.totalPoints,
    correctPredictions: entry.correctPredictions,
    totalPredictions: entry.totalPredictions,
  }));

  const currentUserEntry = currentUserId
    ? leaderboard.find((entry) => entry.userId === currentUserId) ?? null
    : null;

  return { leaderboard, currentUserEntry };
}
