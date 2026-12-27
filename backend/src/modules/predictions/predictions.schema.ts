import { PredictionBucket } from '@prisma/client';
import { z } from 'zod';

export const ALLOWED_BUCKETS = ['0-5', '6-10', '11+'] as const;
export type BucketLabel = (typeof ALLOWED_BUCKETS)[number];

export const createPredictionSchema = z.object({
  innings: z.coerce.number().int().min(1).max(2),
  over: z.coerce.number().int().min(1).max(50),
  bucket: z.enum(ALLOWED_BUCKETS, {
    errorMap: () => ({ message: "Bucket must be one of '0-5', '6-10', or '11+'" }),
  }),
});

export function toPrismaBucket(label: BucketLabel): PredictionBucket {
  switch (label) {
    case '0-5':
      return PredictionBucket.ZERO_TO_FIVE;
    case '6-10':
      return PredictionBucket.SIX_TO_TEN;
    case '11+':
      return PredictionBucket.ELEVEN_PLUS;
  }
}

export function fromPrismaBucket(bucket: PredictionBucket): BucketLabel {
  switch (bucket) {
    case PredictionBucket.ZERO_TO_FIVE:
      return '0-5';
    case PredictionBucket.SIX_TO_TEN:
      return '6-10';
    case PredictionBucket.ELEVEN_PLUS:
      return '11+';
  }
}

export function runsToBucket(runs: number): PredictionBucket {
  if (runs <= 5) {
    return PredictionBucket.ZERO_TO_FIVE;
  }
  if (runs <= 10) {
    return PredictionBucket.SIX_TO_TEN;
  }
  return PredictionBucket.ELEVEN_PLUS;
}

export function scoreBucketPrediction(
  predicted: PredictionBucket,
  actual: PredictionBucket,
): { points: number; isCorrect: boolean } {
  const order: PredictionBucket[] = [
    PredictionBucket.ZERO_TO_FIVE,
    PredictionBucket.SIX_TO_TEN,
    PredictionBucket.ELEVEN_PLUS,
  ];
  const distance = Math.abs(order.indexOf(predicted) - order.indexOf(actual));
  if (distance === 0) {
    return { points: 10, isCorrect: true };
  }
  if (distance === 1) {
    return { points: 3, isCorrect: false };
  }
  return { points: 0, isCorrect: false };
}
