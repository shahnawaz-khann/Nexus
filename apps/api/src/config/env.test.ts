import { describe, expect, it } from 'vitest';
import { loadEnv } from './env.js';

const baseEnv = {
  DATABASE_URL: 'postgresql://nexus:pass@localhost:5434/nexus_dev',
};

describe('loadEnv', () => {
  it('loads valid development defaults', () => {
    const env = loadEnv({ ...baseEnv, NODE_ENV: 'development' });
    expect(env.PORT).toBe(4000);
    expect(env.AUTH_PROVIDER).toBe('clerk');
    expect(env.LLM_PROVIDER).toBe('gemini');
    expect(env.GEMINI_MODEL).toBe('gemini-2.5-flash');
  });

  it('rejects AUTH_PROVIDER=test outside test environment', () => {
    expect(() =>
      loadEnv({ ...baseEnv, NODE_ENV: 'production', AUTH_PROVIDER: 'test' }),
    ).toThrow(/AUTH_PROVIDER=test is strictly prohibited outside NODE_ENV=test/);

    expect(() =>
      loadEnv({ ...baseEnv, NODE_ENV: 'development', AUTH_PROVIDER: 'test' }),
    ).toThrow(/AUTH_PROVIDER=test is strictly prohibited outside NODE_ENV=test/);
  });

  it('allows AUTH_PROVIDER=test when NODE_ENV=test', () => {
    const env = loadEnv({ ...baseEnv, NODE_ENV: 'test', AUTH_PROVIDER: 'test', LLM_PROVIDER: 'mock' });
    expect(env.AUTH_PROVIDER).toBe('test');
    expect(env.LLM_PROVIDER).toBe('mock');
  });

  it('requires CLERK_SECRET_KEY and GEMINI_API_KEY in production', () => {
    expect(() =>
      loadEnv({ ...baseEnv, NODE_ENV: 'production', AUTH_PROVIDER: 'clerk', LLM_PROVIDER: 'gemini' }),
    ).toThrow(/CLERK_SECRET_KEY is required in production/);
  });
});
