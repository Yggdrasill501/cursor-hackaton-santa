// Import first in every test file that touches Postgres: it points the shared `db` at the test
// database before anything opens the pool, so tests never wipe the dev database.
import "../env";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { db, resetDemo } from "@repo/db";
import { FileMigrationProvider, Migrator } from "kysely/migration";

const devUrl =
  process.env.DATABASE_URL ??
  "postgres://postgres:postgres@localhost:5436/blinder";
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  devUrl.replace(/\/[^/?]+(\?|$)/, "/blinder_test$1");

// Test rows never go to Better Stack.
delete process.env.BETTERSTACK_SOURCE_TOKEN;
delete process.env.BETTERSTACK_INGEST_HOST;

const migrationFolder = fileURLToPath(
  new URL("../../../../packages/db/migrations", import.meta.url),
);

let migrated: Promise<void> | null = null;

async function migrate(): Promise<void> {
  const migrator = new Migrator({
    db,
    provider: new FileMigrationProvider({ fs, path, migrationFolder }),
  });
  const { error } = await migrator.migrateToLatest();
  if (error) throw error;
}

/** Migrates the test database once per process, then wipes run data and reseeds. */
export async function freshDb(): Promise<void> {
  migrated ??= migrate();
  await migrated;
  await resetDemo(db);
}

export { db };
