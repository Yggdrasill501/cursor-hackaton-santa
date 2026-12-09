import type { EventRow } from "@repo/contract";
import { db, jsonb, type DB, type Kysely, type Transaction } from "@repo/db";

export type Executor = Kysely<DB> | Transaction<DB>;
export type NewEvent = Omit<EventRow, "id" | "ts">;

/**
 * The one way an event is written. Tokens only: callers check free text with the vault first.
 * Observability taps this function to ship rows to Better Stack.
 */
export async function writeEvent(
  row: NewEvent,
  executor: Executor = db,
): Promise<number> {
  const inserted = await executor
    .insertInto("events")
    .values({
      ...row,
      args: jsonb(row.args),
      result: jsonb(row.result),
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  return inserted.id;
}
