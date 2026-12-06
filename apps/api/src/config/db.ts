import { PrismaClient } from '@prisma/client';

let prismaInstance: PrismaClient | undefined;

export function getPrismaClient(): PrismaClient {
  if (!prismaInstance) {
    prismaInstance = new PrismaClient({
      log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
    });
  }
  return prismaInstance;
}

export async function disconnectPrisma(): Promise<void> {
  if (prismaInstance) {
    await prismaInstance.$disconnect();
    prismaInstance = undefined;
  }
}

export class DatabaseSchemaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DatabaseSchemaError';
  }
}

interface SchemaCheckRow {
  migrations_table: string | null;
  user_profiles_table: string | null;
  workflow_executions_table: string | null;
}

interface FailedMigrationRow {
  migration_name: string;
}

/**
 * Verifies that Prisma migrations have been applied before the API begins
 * serving requests or running background recovery.
 */
export async function verifyDatabaseSchema(
  client: Pick<PrismaClient, '$queryRaw'> = getPrismaClient(),
): Promise<void> {
  const rows = await client.$queryRaw<SchemaCheckRow[]>`
    SELECT
      to_regclass('public._prisma_migrations')::text AS migrations_table,
      to_regclass('public.user_profiles')::text AS user_profiles_table,
      to_regclass('public.workflow_executions')::text AS workflow_executions_table
  `;

  const row = rows[0];
  const missing: string[] = [];
  if (!row?.migrations_table) missing.push('_prisma_migrations');
  if (!row?.user_profiles_table) missing.push('user_profiles');
  if (!row?.workflow_executions_table) missing.push('workflow_executions');

  if (missing.length > 0) {
    throw new DatabaseSchemaError(
      `Database schema is incomplete (missing tables: ${missing.join(', ')}). ` +
        'Run "pnpm --filter @nexus/api prisma:migrate" with DIRECT_URL configured before starting the API.',
    );
  }

  const failedMigrations = await client.$queryRaw<FailedMigrationRow[]>`
    SELECT migration_name
    FROM public._prisma_migrations
    WHERE finished_at IS NULL AND rolled_back_at IS NULL
    ORDER BY started_at ASC
  `;

  if (failedMigrations.length > 0) {
    const names = failedMigrations.map((m) => m.migration_name).join(', ');
    throw new DatabaseSchemaError(
      `Database has unfinished or failed Prisma migrations (${names}). ` +
        'Resolve migration state before starting the API.',
    );
  }
}
