import { findTokens, isToken, TOKEN_RE, type Token } from "@repo/contract";
import type { Executor } from "../events";

async function lookup(
  db: Executor,
  tokens: Token[],
): Promise<Map<Token, string>> {
  if (tokens.length === 0) return new Map();
  const rows = await db
    .selectFrom("vault_entries")
    .select(["token", "real_value"])
    .where("token", "in", tokens)
    .execute();
  return new Map(rows.map((r) => [r.token as Token, r.real_value]));
}

/** Unknown tokens map to null. */
export async function reveal(
  db: Executor,
  tokens: Token[],
): Promise<Record<Token, string | null>> {
  const unique = [...new Set(tokens)];
  const found = await lookup(db, unique);
  const values: Record<Token, string | null> = {};
  for (const t of unique) values[t] = found.get(t) ?? null;
  return values;
}

/** Replaces every known token with its real value; unknown tokens stay as they are. Executor only. */
export async function detokenize(db: Executor, text: string): Promise<string> {
  const found = await lookup(db, findTokens(text));
  return text.replace(TOKEN_RE, (match) =>
    isToken(match) ? (found.get(match) ?? match) : match,
  );
}

/** Which of these tokens exist in the vault (for write_card). */
export async function knownTokens(
  db: Executor,
  tokens: Token[],
): Promise<Set<Token>> {
  const found = await lookup(db, [...new Set(tokens)]);
  return new Set(found.keys());
}
