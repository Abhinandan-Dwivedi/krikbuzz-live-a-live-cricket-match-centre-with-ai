import { z } from 'zod';

export const askQuestionSchema = z.object({
  question: z
    .string()
    .trim()
    .min(2, 'Question must be at least 2 characters')
    .max(500, 'Question cannot exceed 500 characters'),
});

export const moderationOutputSchema = z.object({
  allowed: z.boolean(),
  category: z.string().default('safe'),
  reason: z.string().default(''),
});

export const askOutputSchema = z.object({
  answer: z.string().min(1),
  supported: z.boolean(),
});

export const inningsSummaryOutputSchema = z.object({
  highlights: z.array(z.string().min(5)).min(1).max(3),
});
