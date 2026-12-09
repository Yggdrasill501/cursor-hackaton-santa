export const TOKEN_TYPES = [
  "CHILD",
  "CITY",
  "ADDRESS",
  "EMAIL",
  "PHONE",
] as const;
export type TokenType = (typeof TOKEN_TYPES)[number];

/** Stored and sent form: [[CHILD_7]]. */
export type Token = `[[${TokenType}_${number}]]`;

/** Global regex; reset lastIndex or use findTokens(). */
export const TOKEN_RE = /\[\[([A-Z]+)_(\d+)\]\]/g;

const EXACT_TOKEN_RE = /^\[\[([A-Z]+)_(\d+)\]\]$/;

export function isTokenType(s: string): s is TokenType {
  return (TOKEN_TYPES as readonly string[]).includes(s);
}

/** ("CHILD", 7) -> "[[CHILD_7]]" */
export function formatToken(type: TokenType, n: number): Token {
  if (!Number.isInteger(n) || n < 1) {
    throw new RangeError(`Token number must be a positive integer, got ${n}`);
  }
  return `[[${type}_${n}]]`;
}

export function parseToken(s: string): { type: TokenType; n: number } | null {
  const match = EXACT_TOKEN_RE.exec(s);
  if (!match) return null;
  const [, type, digits] = match;
  if (!type || !digits || !isTokenType(type)) return null;
  const n = Number(digits);
  if (!Number.isSafeInteger(n) || n < 1) return null;
  return { type, n };
}

export function isToken(s: string): s is Token {
  return parseToken(s) !== null;
}

/** Unique, in order of appearance. Unknown types such as [[FOO_1]] are skipped. */
export function findTokens(text: string): Token[] {
  const seen = new Set<Token>();
  for (const match of text.matchAll(TOKEN_RE)) {
    if (isToken(match[0])) seen.add(match[0]);
  }
  return [...seen];
}

/** "[[CHILD_7]]" -> "Child_7" */
export function displayToken(t: Token): string {
  const parsed = parseToken(t);
  if (!parsed) return t;
  const { type, n } = parsed;
  return `${type[0]}${type.slice(1).toLowerCase()}_${n}`;
}

/** Replaces every token with its display form. */
export function displayText(text: string): string {
  return text.replace(TOKEN_RE, (match) =>
    isToken(match) ? displayToken(match) : match,
  );
}

/** Matching key: NFD, strip combining marks, lowercase, collapse whitespace, trim. "TOMÁŠ " -> "tomas" */
export function normalizeValue(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** True if `value` occurs in `text` as whole words, compared with normalizeValue on both sides. */
export function containsValue(text: string, value: string): boolean {
  const needle = normalizeValue(value);
  if (!needle) return false;
  const re = new RegExp(
    `(?<![\\p{L}\\p{N}])${escapeRegExp(needle)}(?![\\p{L}\\p{N}])`,
    "u",
  );
  return re.test(normalizeValue(text));
}

/**
 * Names that are never tokenised, compared with normalizeValue. Perception drops these entities;
 * the vault ignores them too. Santa's own sites (Prague, Rovaniemi) are organisation names, not
 * personal data. Mirrored in services/perception/perception/contract.py.
 */
export const NEVER_TOKENISE = [
  "Santa",
  "Santa Claus",
  "Father Christmas",
  "Ježíšek",
  "Mrs Claus",
  "Mrs. Claus",
  "Rudolph",
  "elf",
  "elves",
  "Prague",
  "Praha",
  "Rovaniemi",
] as const;

const NEVER_TOKENISE_KEYS = new Set<string>(NEVER_TOKENISE.map(normalizeValue));

export function isNeverTokenised(value: string): boolean {
  return NEVER_TOKENISE_KEYS.has(normalizeValue(value));
}
