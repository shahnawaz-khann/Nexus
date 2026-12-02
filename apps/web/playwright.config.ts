import { defineConfig, devices } from '@playwright/test';

const testDbUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://nexus:nexus_test_password@localhost:5433/nexus_test?schema=public';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 45_000,
  use: {
    baseURL: 'http://localhost:3001',
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: [
    {
      command: 'pnpm --filter @nexus/api exec tsx src/server.ts',
      cwd: '../..',
      port: 4001,
      reuseExistingServer: false,
      env: {
        NODE_ENV: 'test',
        PORT: '4001',
        CORS_ORIGIN: 'http://localhost:3001',
        DATABASE_URL: testDbUrl,
        AUTH_PROVIDER: 'test',
        LLM_PROVIDER: 'mock',
      },
    },
    {
      command: 'pnpm exec next dev -p 3001',
      port: 3001,
      reuseExistingServer: false,
      env: {
        NEXT_PUBLIC_API_URL: 'http://localhost:4001/api/v1',
        NEXT_PUBLIC_AUTH_PROVIDER: 'test',
      },
    },
  ],
});
