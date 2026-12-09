import type { EventRow } from "@repo/contract";
import { db, jsonb, type DB, type Kysely, type Transaction } from "@repo/db";
import { shipEvent } from "./observability";
import { toEventRow } from "./rows";

export type Executor = Kysely<DB> | Transaction<DB>;
export type NewEvent = Omit<EventRow, "id" | "ts">;

/**
 * The one way an event is written. Tokens only: callers check free text with the vault first.
 * Returns the stored row. Outside a transaction the row is shipped to Better Stack at once;
 * inside one, the caller ships the returned rows with shipEvent after the commit, so a rolled
 * back event never reaches the logs.
 */
export async function writeEvent(
  row: NewEvent,
  executor: Executor = db,
): Promise<EventRow> {
  const inserted = await executor
    .insertInto("events")
    .values({
      ...row,
      args: jsonb(row.args),
      result: jsonb(row.result),
    })
    .returningAll()
    .executeTakeFirstOrThrow();
  const stored = toEventRow(inserted);
  if (!executor.isTransaction) shipEvent(stored);
  return stored;
}
