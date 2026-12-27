import { GoogleGenAI } from '@google/genai';
import { env, isGeminiConfigured } from '../../config/env';
import { AppError } from '../../middleware/errorHandler';

let clientInstance: GoogleGenAI | null = null;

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

export async function generateGeminiJson<T>(options: {
  systemInstruction: string;
  prompt: string;
  timeoutMs?: number;
  temperature?: number;
}): Promise<T> {
  const ai = getGeminiClient();
  const timeoutMs = options.timeoutMs ?? 12000;

  const generatePromise = ai.models.generateContent({
    model: env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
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
  const text = response.text?.trim();
  if (!text) {
    throw new AppError(503, 'AI service returned an empty response', 'AI_EMPTY_RESPONSE');
  }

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
}): Promise<string> {
  const ai = getGeminiClient();
  const timeoutMs = options.timeoutMs ?? 10000;

  const generatePromise = ai.models.generateContent({
    model: env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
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
  const text = response.text?.trim();
  if (!text) {
    throw new AppError(503, 'AI service returned an empty response', 'AI_EMPTY_RESPONSE');
  }
  return text;
}
