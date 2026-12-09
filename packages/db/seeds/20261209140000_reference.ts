import type { Kysely } from "kysely";
import { seedReference } from "../src/demo";
import type { DB } from "../src/schema";

// Organisations, items, stock and the pinned vault entries. Safe to run twice.
export async function seed(db: Kysely<DB>): Promise<void> {
  await seedReference(db);
}
