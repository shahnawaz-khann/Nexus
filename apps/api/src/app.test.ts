import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { loadEnv } from './config/env.js';
import { disconnectPrisma } from './config/db.js';
import { createApp } from './app.js';

describe('GET /api/v1/health', () => {
  afterAll(async () => {
    await disconnectPrisma();
  });

  it('returns 200 healthy when connected to PostgreSQL', async () => {
    const env = loadEnv({
      NODE_ENV: 'test',
      DATABASE_URL:
        process.env.TEST_DATABASE_URL ??
        'postgresql://nexus:nexus_test_password@localhost:5433/nexus_test?schema=public',
      AUTH_PROVIDER: 'test',
      LLM_PROVIDER: 'mock',
    });

    const app = createApp(env);
    const res = await request(app).get('/api/v1/health');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBe('healthy');
    expect(res.body.data.database).toBe('connected');
    expect(res.headers['x-correlation-id']).toBeTruthy();
  });
});
