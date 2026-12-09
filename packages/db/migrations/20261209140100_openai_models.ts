import { type Kysely, sql } from "kysely";

// OpenAI replaces Anthropic: sonnet -> sol (GPT-6.2 Sol), haiku -> luna (GPT-6 Luna).
const COLUMNS = [
  ["tasks", "model"],
  ["tasks", "fallback_from"],
  ["events", "model"],
  ["events", "fallback_from"],
] as const;

async function swap(
  db: Kysely<unknown>,
  from: readonly [string, string],
  to: readonly [string, string],
  allowed: string,
): Promise<void> {
  for (const [table, column] of COLUMNS) {
    const constraint = `${table}_${column}_check`;
    await sql`ALTER TABLE ${sql.table(table)} DROP CONSTRAINT ${sql.raw(constraint)}`.execute(
      db,
    );
    for (const [i, value] of from.entries()) {
      await sql`UPDATE ${sql.table(table)} SET ${sql.ref(column)} = ${to[i]} WHERE ${sql.ref(column)} = ${value}`.execute(
        db,
      );
    }
    await sql`ALTER TABLE ${sql.table(table)} ADD CONSTRAINT ${sql.raw(constraint)} CHECK (${sql.ref(column)} IN (${sql.raw(allowed)}))`.execute(
      db,
    );
  }
}

export async function up(db: Kysely<unknown>): Promise<void> {
  await swap(
    db,
    ["sonnet", "haiku"],
    ["sol", "luna"],
    "'sol','luna','grok','llama'",
  );
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await swap(
    db,
    ["sol", "luna"],
    ["sonnet", "haiku"],
    "'sonnet','haiku','grok','llama'",
  );
}
