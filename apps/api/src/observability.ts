import type { EventRow } from "@repo/contract";

const TIMEOUT_MS = 2000;

/**
 * Ships one stored event row to Better Stack logs: fire-and-forget, 2 s timeout, every error
 * swallowed, a no-op unless BETTERSTACK_SOURCE_TOKEN and BETTERSTACK_INGEST_HOST are both set.
 * Only ever pass a row as stored in `events` (tokens only): never request bodies, reveal or
 * delivery payloads.
 */
export function shipEvent(row: EventRow): void {
  const token = process.env.BETTERSTACK_SOURCE_TOKEN;
  const host = process.env.BETTERSTACK_INGEST_HOST?.replace(
    /^https?:\/\//,
    "",
  ).replace(/\/+$/, "");
  if (!token || !host) return;
  try {
    void fetch(`https://${host}`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ ...row, dt: row.ts }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }).catch(() => {});
  } catch {
    // Better Stack being unreachable or misconfigured never touches the demo.
  }
}
