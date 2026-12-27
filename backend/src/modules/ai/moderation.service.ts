import { isGeminiConfigured } from '../../config/env';
import { logger } from '../../config/logger';
import { AppError } from '../../middleware/errorHandler';
import { moderationOutputSchema } from './ai.schema';
import { generateGeminiJson, getInteractiveModelPool } from './gemini.client';

export interface ModerationVerdict {
  allowed: boolean;
  category: string;
  reason: string;
}

const MODERATION_SYSTEM_INSTRUCTION = `You are a strict live sports fan-chat content moderator.
Classify the user's chat message for:
- hate speech or slurs
- harassment, personal attacks, threats, or severe profanity/abuse
- sexually explicit content
- spam/scam links

Normal sports banter, cheering, team rivalry, and mild frustration about match performance ARE allowed.
Respond ONLY with valid JSON matching:
{
  "allowed": boolean,
  "category": "safe" | "abuse" | "harassment" | "hate_speech" | "spam" | "explicit",
  "reason": string
}`;

/**
 * Fail-closed moderation: if GEMINI_API_KEY is missing, times out, or returns invalid output,
 * this throws AppError(503) so unmoderated messages are never silently accepted.
 */
export async function moderateChatMessage(text: string): Promise<ModerationVerdict> {
  if (!isGeminiConfigured()) {
    throw new AppError(
      503,
      'Chat moderation AI is unavailable (GEMINI_API_KEY not configured). Message rejected by fail-closed policy.',
      'MODERATION_UNAVAILABLE',
    );
  }

  try {
    const raw = await generateGeminiJson<unknown>({
      systemInstruction: MODERATION_SYSTEM_INSTRUCTION,
      prompt: `Classify this fan chat message:\n${JSON.stringify({ message: text })}`,
      timeoutMs: 8000,
      temperature: 0,
      models: getInteractiveModelPool(),
    });

    const parsed = moderationOutputSchema.safeParse(raw);
    if (!parsed.success) {
      throw new AppError(503, 'Moderation service returned invalid verdict', 'MODERATION_INVALID_OUTPUT');
    }

    return parsed.data;
  } catch (err) {
    if (err instanceof AppError) {
      throw err;
    }
    logger.error('Gemini moderation failure', {
      error: err instanceof Error ? err.message : String(err),
    });
    throw new AppError(
      503,
      'Chat moderation AI is temporarily unavailable. Please try again shortly.',
      'MODERATION_UNAVAILABLE',
    );
  }
}
