import { jsonb, sql, type Kysely, type Transaction } from "./index";
import type { DB } from "./schema";
import { ITEMS, ORGANISATIONS, STOCK, VAULT_SEED } from "./seed-data";

/** Inserts reference data. Idempotent: never overwrites existing rows or live stock. */
export async function seedReference(db: Kysely<DB>): Promise<void> {
  await db.transaction().execute(insertReference);
}

async function insertReference(trx: Transaction<DB>): Promise<void> {
  await trx
    .insertInto("organisations")
    .values(ORGANISATIONS)
    .onConflict((oc) => oc.doNothing())
    .execute();
  await trx
    .insertInto("items")
    .values(
      ITEMS.map((item) => ({
        ...item,
        attrs: jsonb(item.attrs),
      })),
    )
    .onConflict((oc) => oc.doNothing())
    .execute();
  await trx
    .insertInto("stock")
    .values(STOCK)
    .onConflict((oc) => oc.doNothing())
    .execute();
  await trx
    .insertInto("vault_entries")
    .values(VAULT_SEED.map((row) => ({ ...row, seeded: true })))
    .onConflict((oc) => oc.doNothing())
    .execute();
}

/**
 * Wipes run data between rehearsals: request IDs restart at 1, unseeded vault entries go,
 * and stock returns to seed levels with nothing reserved.
 */
export async function resetDemo(db: Kysely<DB>): Promise<void> {
  await db.transaction().execute(async (trx) => {
    await sql`
      TRUNCATE events, alerts, tasks, transfers, requests RESTART IDENTITY CASCADE
    `.execute(trx);
    await trx.deleteFrom("vault_entries").where("seeded", "=", false).execute();
    await trx.deleteFrom("stock").execute();
    await insertReference(trx);
  });
}
