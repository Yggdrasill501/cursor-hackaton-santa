import type { Token } from "@repo/contract";
import type { Executor } from "../events";
import { foldWithMap, wholeWordRegExp, needlesFor } from "./match";

export class RealValueError extends Error {
  readonly token: Token;
  constructor(token: Token) {
    // Names the token, never the value: an agent can fix this without seeing who it is.
    super(`text contains a real value (${token})`);
    this.name = "RealValueError";
    this.token = token;
  }
}

interface Matcher {
  token: Token;
  patterns: RegExp[];
}

/** No cache: a few dozen rows, and demo:reset changes them from another process. */
async function loadMatchers(db: Executor): Promise<Matcher[]> {
  const rows = await db
    .selectFrom("vault_entries")
    .select(["token", "type", "real_value"])
    .orderBy("type")
    .orderBy("n")
    .execute();
  return rows.map((r) => ({
    token: r.token as Token,
    patterns: needlesFor(r.type, r.real_value).map(wholeWordRegExp),
  }));
}

function hits(matcher: Matcher, folded: string): boolean {
  return matcher.patterns.some((re) => {
    re.lastIndex = 0;
    return re.test(folded);
  });
}

/** Loads the vault once and returns a function giving the token of the first real value in a text, or null. */
export async function realValueChecker(
  db: Executor,
): Promise<(text: string) => Token | null> {
  const matchers = await loadMatchers(db);
  return (text) => {
    const { folded } = foldWithMap(text);
    return matchers.find((m) => hits(m, folded))?.token ?? null;
  };
}

/** The token of the first vault value found in `text`, or null. */
export async function findRealValue(
  db: Executor,
  text: string,
): Promise<Token | null> {
  return (await realValueChecker(db))(text);
}

/** Throws RealValueError if `text` contains any vault real value, ignoring case and diacritics. */
export async function assertNoRealValues(
  db: Executor,
  text: string,
): Promise<void> {
  const token = await findRealValue(db, text);
  if (token) throw new RealValueError(token);
}

/**
 * Distinct vault real values found in the request's shared rows: requests.text_with_tokens,
 * verdict_reason and attrs, tasks.input, output and error, events.saw_text, args and result.
 * Should be 0.
 */
export async function countNamesSeen(
  db: Executor,
  request_id: number,
): Promise<number> {
  const [request, tasks, events] = await Promise.all([
    db
      .selectFrom("requests")
      .select(["text_with_tokens", "verdict_reason", "attrs"])
      .where("id", "=", request_id)
      .executeTakeFirst(),
    db
      .selectFrom("tasks")
      .select(["input", "output", "error"])
      .where("request_id", "=", request_id)
      .execute(),
    db
      .selectFrom("events")
      .select(["saw_text", "args", "result"])
      .where("request_id", "=", request_id)
      .execute(),
  ]);
  if (!request) return 0;

  const texts: string[] = [
    request.text_with_tokens,
    request.verdict_reason ?? "",
    JSON.stringify(request.attrs),
  ];
  for (const t of tasks) {
    texts.push(
      JSON.stringify(t.input),
      JSON.stringify(t.output),
      t.error ?? "",
    );
  }
  for (const e of events) {
    texts.push(
      e.saw_text ?? "",
      JSON.stringify(e.args),
      JSON.stringify(e.result),
    );
  }
  const folded = foldWithMap(texts.join("\n")).folded;

  const seen = new Set<Token>();
  for (const m of await loadMatchers(db)) {
    if (hits(m, folded)) seen.add(m.token);
  }
  return seen.size;
}
