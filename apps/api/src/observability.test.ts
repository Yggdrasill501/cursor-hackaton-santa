import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import type { EventRow } from "@repo/contract";
import { shipEvent } from "./observability";

const ROW: EventRow = {
  id: 1,
  ts: "2026-12-09T14:00:00.000Z",
  request_id: 1,
  task_id: null,
  org_id: "santa-hq",
  lane: null,
  actor_kind: "system",
  agent: "Intake",
  model: null,
  fallback_from: null,
  action: "anonymised",
  saw_text: null,
  args: { counts: { CHILD: 1 } },
  result: { tokens: ["[[CHILD_7]]"] },
  ok: true,
  duration_ms: null,
};

describe("shipEvent", () => {
  const realFetch = globalThis.fetch;
  const env = { ...process.env };
  afterEach(() => {
    globalThis.fetch = realFetch;
    process.env.BETTERSTACK_SOURCE_TOKEN = env.BETTERSTACK_SOURCE_TOKEN;
    process.env.BETTERSTACK_INGEST_HOST = env.BETTERSTACK_INGEST_HOST;
    if (env.BETTERSTACK_SOURCE_TOKEN === undefined)
      delete process.env.BETTERSTACK_SOURCE_TOKEN;
    if (env.BETTERSTACK_INGEST_HOST === undefined)
      delete process.env.BETTERSTACK_INGEST_HOST;
  });

  function recordFetch(fail = false) {
    const calls: { url: string; init: RequestInit }[] = [];
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      if (fail) throw new Error("unreachable");
      return new Response(null, { status: 202 });
    }) as typeof fetch;
    return calls;
  }

  it("posts the stored row with dt to the ingest host", () => {
    process.env.BETTERSTACK_SOURCE_TOKEN = "tok";
    process.env.BETTERSTACK_INGEST_HOST = "in.example.test";
    const calls = recordFetch();
    shipEvent(ROW);
    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.url, "https://in.example.test");
    const headers = calls[0]?.init.headers as Record<string, string>;
    assert.equal(headers.authorization, "Bearer tok");
    assert.deepEqual(JSON.parse(calls[0]?.init.body as string), {
      ...ROW,
      dt: ROW.ts,
    });
    assert.ok(calls[0]?.init.signal instanceof AbortSignal);
  });

  it("does nothing unless both variables are set", () => {
    const calls = recordFetch();
    delete process.env.BETTERSTACK_SOURCE_TOKEN;
    process.env.BETTERSTACK_INGEST_HOST = "in.example.test";
    shipEvent(ROW);
    process.env.BETTERSTACK_SOURCE_TOKEN = "tok";
    delete process.env.BETTERSTACK_INGEST_HOST;
    shipEvent(ROW);
    assert.equal(calls.length, 0);
  });

  it("swallows a failing fetch", async () => {
    process.env.BETTERSTACK_SOURCE_TOKEN = "tok";
    process.env.BETTERSTACK_INGEST_HOST = "in.example.test";
    recordFetch(true);
    shipEvent(ROW);
    await new Promise((resolve) => setImmediate(resolve));
  });
});
