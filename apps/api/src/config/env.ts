import { z } from 'zod';

const booleanString = z.enum(['true', 'false']);

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3001),
    DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
    DATABASE_SSL: booleanString.default('false'),
    DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(50).default(10),
    JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
    JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().min(60).max(86400).default(600),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(14),
    CORS_ORIGINS: z.string().default('http://localhost:5173'),
    COOKIE_SECURE: booleanString.optional(),
    COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default('lax'),
    TRUST_PROXY: z.string().default('false'),
    LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error', 'silent']).default('info'),
    GLOBAL_RATE_LIMIT: z.coerce.number().int().min(1).max(100000).default(300),
    STORAGE_DRIVER: z.enum(['supabase', 'local']).default('supabase'),
    SUPABASE_URL: z.string().optional(),
    SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
    STORAGE_BUCKET: z.string().min(1).default('journal-media'),
    MEDIA_SIGNED_URL_TTL_SECONDS: z.coerce.number().int().min(60).max(86400).default(3600),
    LOCAL_STORAGE_DIR: z.string().min(1).default('./var/uploads'),
    PUBLIC_API_URL: z.string().optional(),
    SWAGGER_ENABLED: booleanString.optional(),
  })
  .superRefine((env, ctx) => {
    if (env.STORAGE_DRIVER === 'supabase') {
      if (!env.SUPABASE_URL) {
        ctx.addIssue({ code: 'custom', path: ['SUPABASE_URL'], message: 'SUPABASE_URL is required when STORAGE_DRIVER=supabase' });
      }
      if (!env.SUPABASE_SERVICE_ROLE_KEY) {
        ctx.addIssue({
          code: 'custom',
          path: ['SUPABASE_SERVICE_ROLE_KEY'],
          message: 'SUPABASE_SERVICE_ROLE_KEY is required when STORAGE_DRIVER=supabase',
        });
      }
    }

    const secure = env.COOKIE_SECURE ?? env.NODE_ENV === 'production';
    if (env.COOKIE_SAMESITE === 'none' && !secure) {
      ctx.addIssue({
        code: 'custom',
        path: ['COOKIE_SAMESITE'],
        message: 'COOKIE_SAMESITE=none requires COOKIE_SECURE=true',
      });
    }

    if (env.NODE_ENV === 'production' && env.JWT_ACCESS_SECRET.includes('replace-with')) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_ACCESS_SECRET'],
        message: 'JWT_ACCESS_SECRET still contains the example value',
      });
    }
  });

export type AppEnv = z.infer<typeof envSchema>;

/**
 * ConfigModule calls this with the merged environment. Returning the parsed
 * object means every consumer reads validated, typed values.
 */
export function validateEnv(raw: Record<string, unknown>): Record<string, unknown> {
  const input: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (value !== undefined && value !== '') input[key] = value;
  }

  const parsed = envSchema.safeParse(input);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((issue) => `- ${issue.path.join('.') || 'env'}: ${issue.message}`);
    throw new Error(`Invalid environment configuration:\n${lines.join('\n')}`);
  }
  return parsed.data;
}

export function parseEnv(raw: Record<string, unknown>): AppEnv {
  return validateEnv(raw) as unknown as AppEnv;
}
