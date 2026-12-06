import { describe, expect, it, vi } from 'vitest';
import { DatabaseSchemaError, verifyDatabaseSchema } from './db.js';

describe('verifyDatabaseSchema', () => {
  it('succeeds when required tables exist and no failed migrations remain', async () => {
    const queryRaw = vi
      .fn()
      .mockResolvedValueOnce([
        {
          migrations_table: '_prisma_migrations',
          user_profiles_table: 'user_profiles',
          workflow_executions_table: 'workflow_executions',
        },
      ])
      .mockResolvedValueOnce([]);

    await expect(verifyDatabaseSchema({ $queryRaw: queryRaw })).resolves.toBeUndefined();
    expect(queryRaw).toHaveBeenCalledTimes(2);
  });

  it('throws a clear DatabaseSchemaError when workflow_executions or migrations table is missing', async () => {
    const queryRaw = vi.fn().mockResolvedValueOnce([
      {
        migrations_table: null,
        user_profiles_table: null,
        workflow_executions_table: null,
      },
    ]);

    await expect(verifyDatabaseSchema({ $queryRaw: queryRaw })).rejects.toThrowError(
      DatabaseSchemaError,
    );

    queryRaw.mockResolvedValueOnce([
      {
        migrations_table: '_prisma_migrations',
        user_profiles_table: 'user_profiles',
        workflow_executions_table: null,
      },
    ]);

    await expect(verifyDatabaseSchema({ $queryRaw: queryRaw })).rejects.toThrowError(
      /workflow_executions.*prisma:migrate/,
    );
  });

  it('throws DatabaseSchemaError when an unfinished migration exists', async () => {
    const queryRaw = vi
      .fn()
      .mockResolvedValueOnce([
        {
          migrations_table: '_prisma_migrations',
          user_profiles_table: 'user_profiles',
          workflow_executions_table: 'workflow_executions',
        },
      ])
      .mockResolvedValueOnce([{ migration_name: '20261202093631_phase3_engine_schema' }]);

    await expect(verifyDatabaseSchema({ $queryRaw: queryRaw })).rejects.toThrowError(
      /20261202093631_phase3_engine_schema/,
    );
  });
});
