import {
  formatToken,
  isNeverTokenised,
  normalizeValue,
  type Token,
  type TokenType,
} from "@repo/contract";
import { resolveCityAlias, sql, type DB, type Transaction } from "@repo/db";

/** One constant for the whole vault ("blinder" in ASCII), so parallel intakes never race on n. */
const VAULT_LOCK_ID = 0x626c696e646572;

/** Takes the vault-wide advisory lock for the current transaction. Call first inside db.transaction(). */
export async function lockVault(trx: Transaction<DB>): Promise<void> {
  await sql`SELECT pg_advisory_xact_lock(${VAULT_LOCK_ID})`.execute(trx);
}

/** The base value the vault stores and matches for this type (cities resolve their aliases). */
export function baseValue(value: string, type: TokenType): string {
  const trimmed = value.normalize("NFC").trim();
  return type === "CITY" ? resolveCityAlias(trimmed) : trimmed;
}

/**
 * Same (type, normalised value) -> same token; a new value takes the next n for its type.
 * Returns null for NEVER_TOKENISE values. Must run inside a transaction holding lockVault.
 */
export async function tokenize(
  trx: Transaction<DB>,
  value: string,
  type: TokenType,
): Promise<Token | null> {
  if (isNeverTokenised(value)) return null;
  const real = baseValue(value, type);
  const key = normalizeValue(real);
  if (!key) return null;

  const existing = await trx
    .selectFrom("vault_entries")
    .select("token")
    .where("type", "=", type)
    .where("normalized_value", "=", key)
    .executeTakeFirst();
  if (existing) return existing.token as Token;

  const { max } = await trx
    .selectFrom("vault_entries")
    .select((eb) => eb.fn.max<number | null>("n").as("max"))
    .where("type", "=", type)
    .executeTakeFirstOrThrow();
  const n = (max ?? 0) + 1;
  const token = formatToken(type, n);
  await trx
    .insertInto("vault_entries")
    .values({
      token,
      type,
      n,
      real_value: real,
      normalized_value: key,
      seeded: false,
    })
    .execute();
  return token;
}
