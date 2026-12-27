import { z } from 'zod';

export const createChatSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, 'Message cannot be empty')
    .max(300, 'Message cannot exceed 300 characters'),
});

export type CreateChatInput = z.infer<typeof createChatSchema>;
