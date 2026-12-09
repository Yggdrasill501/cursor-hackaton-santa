import {
  isNeverTokenised,
  normalizeValue,
  parseToken,
  type IntakeEntity,
  type Token,
  type TokenType,
} from "@repo/contract";
import type { DB, Transaction } from "@repo/db";
import { findSpans, foldWithMap, needlesFor } from "./match";
import { baseValue, tokenize } from "./tokenize";

export interface Anonymized {
  text_with_tokens: string;
  /** In order of first appearance in the text, no duplicates. */
  tokens: Token[];
  /** First token of each type, for subject_token, city_token, address_token. */
  first: Partial<Record<TokenType, Token>>;
  /** Base value of the first CITY, for zoneForCity. */
  city_value: string | null;
  /** Distinct tokens per type. */
  counts: Partial<Record<TokenType, number>>;
}

interface Entity {
  text: string;
  type: TokenType;
  start: number;
  key: string;
}

/**
 * A single-word CHILD value that is one word of a longer CHILD value in the same request
 * ("Peter" next to "Peter Theil") takes that value's token and gets no vault row of its own.
 */
function fullNameOf(e: Entity, all: Entity[]): Entity | undefined {
  if (e.type !== "CHILD" || e.key.includes(" ")) return undefined;
  return all.find(
    (f) =>
      f !== e &&
      f.type === "CHILD" &&
      f.key.includes(" ") &&
      f.key.split(" ").includes(e.key),
  );
}

/**
 * Tokenises perception's entities and replaces every whole-word occurrence of their values,
 * ignoring case and diacritics. Entity offsets are not used: Python and JavaScript count string
 * positions differently, and matching on values also catches repeats reported once.
 * Must run inside a transaction holding lockVault.
 */
export async function anonymize(
  trx: Transaction<DB>,
  text: string,
  entities: IntakeEntity[],
): Promise<Anonymized> {
  const source = text.normalize("NFC");
  const kept: Entity[] = entities
    .map((e) => {
      const value = e.text.normalize("NFC").trim();
      return {
        text: value,
        type: e.type,
        start: e.start,
        key: normalizeValue(value),
      };
    })
    .filter((e) => e.key && !isNeverTokenised(e.text))
    .sort((a, b) => a.start - b.start);

  // Tokenise in text order (fixes numbering), then give name parts their full name's token.
  const tokenOf = new Map<Entity, Token>();
  for (const e of kept) {
    if (fullNameOf(e, kept)) continue;
    const token = await tokenize(trx, e.text, e.type);
    if (token) tokenOf.set(e, token);
  }
  for (const e of kept) {
    const full = fullNameOf(e, kept);
    const token = full && tokenOf.get(full);
    if (token) tokenOf.set(e, token);
  }

  // (needle, token) pairs: the values perception flagged first, then each multi-word child's
  // name parts, so "Love, Peter" goes even if perception reported only "Peter Theil".
  const pairs = new Map<string, Token>();
  const add = (value: string, token: Token) => {
    const key = normalizeValue(value);
    if (key && !isNeverTokenised(key) && !pairs.has(key)) pairs.set(key, token);
  };
  for (const e of kept) {
    const token = tokenOf.get(e);
    if (!token) continue;
    add(e.text, token);
    if (e.type === "CITY") add(baseValue(e.text, "CITY"), token);
  }
  for (const e of kept) {
    const token = tokenOf.get(e);
    if (token && e.type === "CHILD") {
      for (const part of needlesFor("CHILD", e.text).slice(1)) add(part, token);
    }
  }

  // Longest first; a match may not overlap an earlier replacement.
  const folded = foldWithMap(source);
  const spans: { start: number; end: number; token: Token }[] = [];
  const sorted = [...pairs].sort(([a], [b]) => b.length - a.length);
  for (const [needle, token] of sorted) {
    for (const [start, end] of findSpans(folded, needle)) {
      if (spans.some((s) => start < s.end && s.start < end)) continue;
      spans.push({ start, end, token });
    }
  }

  let out = source;
  for (const s of [...spans].sort((a, b) => b.start - a.start)) {
    out = out.slice(0, s.start) + s.token + out.slice(s.end);
  }

  const tokens: Token[] = [];
  const push = (t: Token) => {
    if (!tokens.includes(t)) tokens.push(t);
  };
  for (const s of [...spans].sort((a, b) => a.start - b.start)) push(s.token);
  for (const e of kept) {
    const t = tokenOf.get(e);
    if (t) push(t);
  }

  const first: Partial<Record<TokenType, Token>> = {};
  let city_value: string | null = null;
  for (const e of kept) {
    const t = tokenOf.get(e);
    if (!t) continue;
    first[e.type] ??= t;
    if (e.type === "CITY" && city_value === null) {
      city_value = baseValue(e.text, "CITY");
    }
  }

  const counts: Partial<Record<TokenType, number>> = {};
  for (const t of tokens) {
    const parsed = parseToken(t);
    if (parsed) counts[parsed.type] = (counts[parsed.type] ?? 0) + 1;
  }

  return { text_with_tokens: out, tokens, first, city_value, counts };
}
