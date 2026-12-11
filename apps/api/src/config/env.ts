import { z } from 'zod';

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(1),
    CORS_ORIGIN: z.string().min(1).default('http://localhost:3000'),
    DATABASE_URL: z.string().url('DATABASE_URL must be a valid PostgreSQL connection URL'),
    DIRECT_URL: z.string().url('DIRECT_URL must be a valid PostgreSQL connection URL').optional(),
    AUTH_PROVIDER: z.enum(['clerk', 'test']).default('clerk'),
    CLERK_SECRET_KEY: z.string().optional(),
    CLERK_JWT_KEY: z.string().optional(),
    CLERK_AUTHORIZED_PARTIES: z.string().optional(),
    LLM_PROVIDER: z.enum(['gemini', 'mock']).default('gemini'),
    GEMINI_API_KEY: z.string().optional(),
    GEMINI_MODEL: z.string().min(1).default('gemini-2.5-flash'),
    LLM_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(15000),
  })
  .superRefine((data, ctx) => {
    // Enforce that the deterministic test auth provider can NEVER run outside test environments.
    if (data.AUTH_PROVIDER === 'test' && data.NODE_ENV !== 'test') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['AUTH_PROVIDER'],
        message: 'AUTH_PROVIDER=test is strictly prohibited outside NODE_ENV=test',
      });
    }

    if (data.AUTH_PROVIDER === 'clerk' && data.NODE_ENV === 'production' && !data.CLERK_SECRET_KEY) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['CLERK_SECRET_KEY'],
        message: 'CLERK_SECRET_KEY is required in production when AUTH_PROVIDER=clerk',
      });
    }

    if (data.LLM_PROVIDER === 'gemini' && data.NODE_ENV === 'production' && !data.GEMINI_API_KEY) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['GEMINI_API_KEY'],
        message: 'GEMINI_API_KEY is required in production when LLM_PROVIDER=gemini',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

export function loadEnv(rawEnv: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(rawEnv);
  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${formatted}`);
  }
  return parsed.data;
}
