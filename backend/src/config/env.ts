import dotenv from 'dotenv';
import path from 'path';
import { z } from 'zod';

// Load backend/.env first, then fallback to root .env if present
dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '../.env') });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(5000),
  FRONTEND_URL: z.string().default('http://localhost:3000'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  JWT_SECRET: z.string().min(8, 'JWT_SECRET must be at least 8 characters').default('dev-local-jwt-secret-change-in-production'),
  JWT_EXPIRES_IN: z.string().default('7d'),
  GEMINI_API_KEY: z.string().optional().default(''),
  GEMINI_MODEL: z.string().default('gemini-2.5-flash'),
  AI_COMMENTARY_MODE: z.enum(['active_only', 'always']).default('active_only'),
  REDIS_URL: z
    .string()
    .optional()
    .default('')
    .transform((v) => v.trim())
    .refine(
      (v) => {
        if (!v) return true;
        try {
          const parsedUrl = new URL(v);
          return parsedUrl.protocol === 'redis:' || parsedUrl.protocol === 'rediss:';
        } catch {
          return false;
        }
      },
      {
        message:
          "REDIS_URL must be a valid redis:// or rediss:// URL (if copied from Upstash CLI like 'redis-cli --tls -u redis://...', strip 'redis-cli --tls -u ' and use 'rediss://...')",
      },
    ),
  SIMULATOR_ENABLED: z
    .string()
    .optional()
    .default('true')
    .transform((v) => v.toLowerCase() !== 'false'),
  SIMULATOR_INTERVAL_MS: z.coerce.number().int().min(500).max(60000).default(3000),
  SIMULATOR_MATCH_ID: z.string().default('demo'),
  WS_REQUIRE_AUTH: z
    .string()
    .optional()
    .default('false')
    .transform((v) => v.toLowerCase() === 'true'),
  ADMIN_EMAIL: z.string().optional().default(''),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
export const isGeminiConfigured = (): boolean => env.GEMINI_API_KEY.trim().length > 0;
export const isRedisConfigured = (): boolean => env.REDIS_URL.trim().length > 0;
