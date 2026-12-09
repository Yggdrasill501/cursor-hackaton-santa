import {
  isNeverTokenised,
  normalizeValue,
  type TokenType,
} from "@repo/contract";
import { CITY_ALIASES } from "@repo/db";

/**
 * A lowercased copy of `text` without diacritics, with a map from every code unit of the copy
 * back to the original span it came from. Same folding as normalizeValue, minus the whitespace
 * collapse, which the needle regex handles with \s+.
 */
export interface FoldedText {
  folded: string;
  start: number[];
  end: number[];
}

export function foldWithMap(text: string): FoldedText {
  let folded = "";
  const start: number[] = [];
  const end: number[] = [];
  let i = 0;
  for (const ch of text) {
    const piece = ch.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    for (let k = 0; k < piece.length; k++) {
      start.push(i);
      end.push(i + ch.length);
    }
    folded += piece;
    i += ch.length;
  }
  return { folded, start, end };
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Whole-word regex for a normalizeValue()d needle; any run of whitespace matches a space. */
export function wholeWordRegExp(needle: string): RegExp {
  const body = needle.split(" ").map(escapeRegExp).join("\\s+");
  return new RegExp(`(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`, "gu");
}

/** Every whole-word match of `needle` in the folded text, as [start, end) in the original text. */
export function findSpans(
  text: FoldedText,
  needle: string,
): [number, number][] {
  if (!needle) return [];
  const spans: [number, number][] = [];
  for (const m of text.folded.matchAll(wholeWordRegExp(needle))) {
    const s = m.index;
    const e = s + m[0].length - 1;
    const from = text.start[s];
    const to = text.end[e];
    if (from !== undefined && to !== undefined) spans.push([from, to]);
  }
  return spans;
}

/**
 * What the real-value checks look for: the whole value, plus each word of 3+ letters of a
 * multi-word CHILD value ("Peter" of "Peter Theil"), so a first name alone is still caught, plus
 * every CITY_ALIASES spelling of a CITY value ("NY" for New York, "Brně" for Brno).
 */
export function needlesFor(
  type: TokenType | string,
  realValue: string,
): string[] {
  const whole = normalizeValue(realValue);
  if (!whole) return [];
  const needles = [whole];
  if (type === "CITY") {
    for (const [alias, city] of Object.entries(CITY_ALIASES)) {
      const key = normalizeValue(alias);
      if (normalizeValue(city) === whole && key && !needles.includes(key)) {
        needles.push(key);
      }
    }
  }
  if (type === "CHILD") {
    const words = whole.split(" ");
    if (words.length > 1) {
      for (const w of words) {
        if (w.length >= 3 && !isNeverTokenised(w) && !needles.includes(w)) {
          needles.push(w);
        }
      }
    }
  }
  return needles;
}
