import { z } from 'zod';

export const ballsQuerySchema = z.object({
  since: z.coerce.number().int().min(0).default(0),
});

export const simulateBodySchema = z
  .object({
    action: z.enum(['ball', 'start', 'stop', 'reset']).default('ball'),
  })
  .optional()
  .default({ action: 'ball' });
