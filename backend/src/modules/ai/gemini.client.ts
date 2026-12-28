import { GoogleGenAI } from '@google/genai';
import { env, isGeminiConfigured } from '../../config/env';
import { logger } from '../../config/logger';
import { AppError } from '../../middleware/errorHandler';

let clientInstance: GoogleGenAI | null = null;
const modelCooldownUntil = new Map<string, number>();
const modelRequestTimestamps = new Map<string, number[]>();
let commentaryRotateIdx = 0;

// Proactive sliding-window cap per model to avoid hitting Free Tier 15 RPM limit
const PROACTIVE_MAX_RPM_PER_MODEL = 12;
const RPM_WINDOW_MS = 60_000;

export function getCommentaryModelPool(): string[] {
  const candidates = Array.from(
    new Set([
      env.GEMINI_MODEL || 'gemini-2.5-flash',
      'gemini-3.1-flash-lite',
      'gemini-3.5-flash-lite',
    ]),
  ).filter(Boolean);

  const offset = commentaryRotateIdx % candidates.length;
  commentaryRotateIdx = (commentaryRotateIdx + 1) % candidates.length;
  return [...candidates.slice(offset), ...candidates.slice(0, offset)];
}

export function getInteractiveModelPool(): string[] {
  return Array.from(
    new Set([
      env.GEMINI_MODEL || 'gemini-2.5-flash',
      'gemini-3.1-flash-lite',
      'gemini-3.7-flash',
      'gemini-flash-latest',
      'gemini-3.5-flash-lite',
    ]),
  ).filter(Boolean);
}

function getGeminiClient(): GoogleGenAI {
  if (!isGeminiConfigured()) {
    throw new AppError(
      503,
      'Gemini AI is not configured. Set GEMINI_API_KEY in environment variables.',
      'AI_NOT_CONFIGURED',
    );
  }
  if (!clientInstance) {
    clientInstance = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY.trim() });
  }
  return clientInstance;
}

function extractHttpStatus(err: unknown): number | null {
  if (err instanceof AppError) {
    return err.statusCode;
  }
  if (
    typeof err === 'object' &&
    err !== null &&
    'status' in err &&
    typeof (err as { status: unknown }).status === 'number'
  ) {
    return (err as { status: number }).status;
  }
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('"code":429') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    return 429;
  }
  if (msg.includes('"code":503') || msg.includes('UNAVAILABLE') || msg.includes('high demand')) {
    return 503;
  }
  if (msg.includes('"code":500') || msg.includes('"status":"INTERNAL"')) {
    return 500;
  }
  if (msg.includes('"code":404') || msg.includes('NOT_FOUND')) {
    return 404;
  }
  return null;
}

function isDailyQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes('PerDay') || msg.includes('requests per day');
}

function parseRetryDelayMs(err: unknown): number {
  const msg = err instanceof Error ? err.message : String(err);
  const match = msg.match(/"retryDelay"\s*:\s*"(\d+)s"/i) || msg.match(/retry in\s+([\d.]+)s/i);
  if (match && match[1]) {
    const seconds = Number(match[1]);
    if (Number.isFinite(seconds) && seconds > 0) {
      // Honor daily reset delays up to 6h instead of retrying every 90s
      const maxDelay = isDailyQuotaError(err) ? 6 * 3600_000 : 90_000;
      return Math.min(Math.ceil(seconds * 1000) + 1500, maxDelay);
    }
  }
  return isDailyQuotaError(err) ? 3600_000 : 50_000;
}

function isModelInCooldown(model: string): boolean {
  const until = modelCooldownUntil.get(model);
  if (!until) {
    return false;
  }
  if (Date.now() >= until) {
    modelCooldownUntil.delete(model);
    return false;
  }
  return true;
}

function isModelUnderProactiveRpmCap(model: string): boolean {
  const now = Date.now();
  const recent = (modelRequestTimestamps.get(model) ?? []).filter((ts) => now - ts < RPM_WINDOW_MS);
  modelRequestTimestamps.set(model, recent);
  return recent.length < PROACTIVE_MAX_RPM_PER_MODEL;
}

function recordModelRequest(model: string): void {
  const now = Date.now();
  const recent = (modelRequestTimestamps.get(model) ?? []).filter((ts) => now - ts < RPM_WINDOW_MS);
  recent.push(now);
  modelRequestTimestamps.set(model, recent);
}

export function hasAvailableCommentaryModel(): boolean {
  if (!isGeminiConfigured()) {
    return false;
  }
  return getCommentaryModelPool().some(
    (m) => !isModelInCooldown(m) && isModelUnderProactiveRpmCap(m),
  );
}

async function runWithModelFallback<T>(
  models: string[],
  exec: (ai: GoogleGenAI, model: string) => Promise<T>,
  enforceProactiveRpm = false,
): Promise<T> {
  const ai = getGeminiClient();
  const available = models.filter(
    (m) => !isModelInCooldown(m) && (!enforceProactiveRpm || isModelUnderProactiveRpmCap(m)),
  );

  if (available.length === 0) {
    throw new AppError(
      429,
      'Gemini models are temporarily paced or in cooldown.',
      'AI_RATE_LIMITED',
    );
  }

  let lastErr: unknown = null;
  for (const model of available) {
    try {
      recordModelRequest(model);
      return await exec(ai, model);
    } catch (err) {
      lastErr = err;
      const status = extractHttpStatus(err);
      if (status === 429) {
        const delayMs = parseRetryDelayMs(err);
        const daily = isDailyQuotaError(err);
        modelCooldownUntil.set(model, Date.now() + delayMs);
        logger.info(
          daily
            ? 'Gemini model daily quota exhausted; pausing model until reset'
            : 'Gemini model RPM limit reached; switching to fallback model',
          { model, cooldownMs: delayMs },
        );
        continue;
      }
      if (status === 503 || status === 500) {
        modelCooldownUntil.set(model, Date.now() + 30_000);
        logger.info('Gemini model temporarily unavailable; switching to fallback model', {
          model,
          status,
        });
        continue;
      }
      if (status === 404) {
        modelCooldownUntil.set(model, Date.now() + 3_600_000);
        logger.info('Gemini model not found; skipping model', { model });
        continue;
      }
      throw err;
    }
  }

  if (extractHttpStatus(lastErr) === 429) {
    throw new AppError(429, 'Gemini API rate limit reached across fallback models.', 'AI_RATE_LIMITED');
  }
  throw lastErr;
}

export async function generateGeminiJson<T>(options: {
  systemInstruction: string;
  prompt: string;
  timeoutMs?: number;
  temperature?: number;
  models?: string[];
  enforceProactiveRpm?: boolean;
}): Promise<T> {
  const timeoutMs = options.timeoutMs ?? 12000;
  const models = options.models ?? getInteractiveModelPool();

  const text = await runWithModelFallback(
    models,
    async (ai, model) => {
      const generatePromise = ai.models.generateContent({
        model,
        contents: options.prompt,
        config: {
          systemInstruction: options.systemInstruction,
          responseMimeType: 'application/json',
          temperature: options.temperature ?? 0.2,
        },
      });

      const timeoutPromise = new Promise<never>((_, reject) => {
        const timer = setTimeout(() => {
          clearTimeout(timer);
          reject(new AppError(503, 'AI service request timed out', 'AI_TIMEOUT'));
        }, timeoutMs);
      });

      const response = await Promise.race([generatePromise, timeoutPromise]);
      const rawText = response.text?.trim();
      if (!rawText) {
        throw new AppError(503, 'AI service returned an empty response', 'AI_EMPTY_RESPONSE');
      }
      return rawText;
    },
    options.enforceProactiveRpm ?? false,
  );

  try {
    return JSON.parse(text) as T;
  } catch {
    throw new AppError(503, 'AI service returned malformed JSON', 'AI_INVALID_JSON');
  }
}

export async function generateGeminiText(options: {
  systemInstruction: string;
  prompt: string;
  timeoutMs?: number;
  temperature?: number;
  models?: string[];
  enforceProactiveRpm?: boolean;
}): Promise<string> {
  const timeoutMs = options.timeoutMs ?? 10000;
  const models = options.models ?? getCommentaryModelPool();

  return runWithModelFallback(
    models,
    async (ai, model) => {
      const generatePromise = ai.models.generateContent({
        model,
        contents: options.prompt,
        config: {
          systemInstruction: options.systemInstruction,
          temperature: options.temperature ?? 0.4,
        },
      });

      const timeoutPromise = new Promise<never>((_, reject) => {
        const timer = setTimeout(() => {
          clearTimeout(timer);
          reject(new AppError(503, 'AI service request timed out', 'AI_TIMEOUT'));
        }, timeoutMs);
      });

      const response = await Promise.race([generatePromise, timeoutPromise]);
      const rawText = response.text?.trim();
      if (!rawText) {
        throw new AppError(503, 'AI service returned an empty response', 'AI_EMPTY_RESPONSE');
      }
      return rawText;
    },
    options.enforceProactiveRpm ?? true,
  );
}
