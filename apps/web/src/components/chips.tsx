import { displayToken, isToken, TOKEN_RE } from "@repo/contract";
import type { ReactNode } from "react";

/** A token as the AI sees it: cold, masked. */
export function Tok({ children }: { children: ReactNode }) {
  return (
    <span className="bg-surface-2 rounded-xs px-1.5 py-px font-mono text-[0.9em] whitespace-nowrap text-[#c9d6ee] shadow-[inset_0_0_0_1px_#222c42]">
      {children}
    </span>
  );
}

/** A real value, revealed by the vault for Santa only: warm. */
export function Real({ children }: { children: ReactNode }) {
  return (
    <span className="text-candle rounded-xs bg-[#f4d58d1a] px-1.5 py-px font-mono text-[0.9em] whitespace-nowrap shadow-[inset_0_0_0_1px_#f4d58d66]">
      {children}
    </span>
  );
}

/** Renders "[[CHILD_7]] wants ..." with every token as a chip. */
export function TokenText({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(TOKEN_RE)) {
    const index = match.index;
    if (index > last) parts.push(text.slice(last, index));
    const raw = match[0];
    parts.push(isToken(raw) ? <Tok key={index}>{displayToken(raw)}</Tok> : raw);
    last = index + raw.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
}
