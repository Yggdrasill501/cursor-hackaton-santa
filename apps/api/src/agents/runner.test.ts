import { db, freshDb } from "../test/db";
import assert from "node:assert/strict";
import { after, beforeEach, describe, it } from "node:test";
import { isToolName, type ToolName } from "@repo/contract";
import { deliver } from "../executor/deliver";
import { intake } from "../routes/intake";
import { getStats } from "../routes/stats";
import { LIVE_LETTER } from "../test/fixtures";
import { callTool, type RunContext } from "../tools";
import {
  chatty,
  hang,
  scriptedClient,
  type Override,
} from "../test/scripted-client";
import { countNamesSeen } from "../vault";
import { LIMITS } from "./limits";
import type { ChatTurn } from "./models";
import { recoverInterruptedRuns, runRequest, type RuntimeDeps } from "./runner";

function deps(
  overrides: Partial<Record<string, Override>> = {},
  extra: Partial<RuntimeDeps> = {},
) {
  const client = scriptedClient(overrides);
  const delivered: number[] = [];
  const d: RuntimeDeps = {
    client,
    limits: { ...LIMITS, fastFallbackTimeoutMs: 200 },
    missingKey: () => null,
    deliver: async (id) => {
      delivered.push(id);
      return deliver(id);
    },
    ...extra,
  };
  return { deps: d, client, delivered };
}

async function eventsOf(requestId: number) {
  return db
    .selectFrom("events")
    .selectAll()
    .where("request_id", "=", requestId)
    .orderBy("id")
    .execute();
}

async function tasksOf(requestId: number) {
  return db
    .selectFrom("tasks")
    .selectAll()
    .where("request_id", "=", requestId)
    .orderBy("id")
    .execute();
}

async function stockOf(org: string) {
  return db
    .selectFrom("stock")
    .select(["qty", "reserved"])
    .where("org_id", "=", org)
    .where("item_id", "=", "robot-army")
    .executeTakeFirstOrThrow();
}

describe("runner", () => {
  beforeEach(freshDb);
  after(() => db.destroy());

  it("runs the live letter end to end: 12 actions, 6 organisations, 4 models, delivered", async () => {
    const { request_id } = await intake(LIVE_LETTER);
    const { deps: d, delivered } = deps();
    await runRequest(request_id, d);

    const request = await db
      .selectFrom("requests")
      .selectAll()
      .where("id", "=", request_id)
      .executeTakeFirstOrThrow();
    assert.equal(request.status, "delivered");
    assert.deepEqual(delivered, [request_id]);
    assert.deepEqual(
      (await tasksOf(request_id)).map((t) => t.status),
      ["done", "done", "done", "done"],
    );

    const events = await eventsOf(request_id);
    const actions = events.filter(
      (e) => e.actor_kind === "agent" && e.ok && isToolName(e.action),
    );
    assert.equal(actions.length, 12);
    assert.deepEqual(
      events
        .filter((e) => e.lane === "stock")
        .map((e) => `${e.agent}: ${e.action}`),
      [
        "Workshop Prague agent: lane_started",
        "Workshop Prague agent: check_stock",
        "Workshop Prague agent: alert_opened",
        "Workshop Prague agent: check_stock",
        "Workshop Prague agent: propose_transfer",
        "Workshop Rovaniemi agent: lane_started",
        "Workshop Rovaniemi agent: accept_transfer",
        "Workshop Prague agent: reserve_item",
        "Workshop Prague agent: alert_resolved",
        "Workshop Prague agent: lane_done",
      ],
    );
    const sawCard =
      events.find((e) => e.lane === "card" && e.action === "lane_started")
        ?.saw_text ?? "";
    assert.match(
      sawCard,
      /^SYSTEM:\nYou are the Card contractor agent of Card contractor/,
    );
    assert.match(
      sawCard,
      /USER:\nRequest: 1\nChild: \[\[CHILD_7\]\]\nGift: Robotic toy army\nLetter:\n/,
    );
    assert.equal(events.at(-1)?.action, "deliver");

    assert.deepEqual(await getStats(db, request_id), {
      request_id,
      organisations: 6,
      models: 4,
      actions: 12,
      names_seen: 0,
    });
    assert.deepEqual(await stockOf("workshop-prague"), { qty: 0, reserved: 0 });
    assert.deepEqual(await stockOf("workshop-rovaniemi"), {
      qty: 2,
      reserved: 0,
    });
  });

  it("falls back from Grok to Sol when Grok fails, visibly", async () => {
    const { request_id } = await intake(LIVE_LETTER);
    const { deps: d } = deps({
      "card:grok": () => {
        throw Object.assign(new Error("Service Unavailable"), { status: 503 });
      },
    });
    await runRequest(request_id, d);

    const card = (await tasksOf(request_id)).find((t) => t.lane === "card");
    assert.equal(card?.status, "done");
    assert.equal(card?.model, "sol");
    assert.equal(card?.fallback_from, "grok");
    const events = (await eventsOf(request_id)).filter(
      (e) => e.lane === "card",
    );
    assert.deepEqual(
      events.map((e) => [e.action, e.model, e.fallback_from]),
      [
        ["lane_started", "grok", null],
        ["model_fallback", "sol", "grok"],
        ["lane_started", "sol", "grok"],
        ["write_card", "sol", "grok"],
        ["lane_done", "sol", "grok"],
      ],
    );
    assert.deepEqual(events[1]?.result, {
      reason: "provider error: 503 Service Unavailable",
    });
    // Grok failed before any tool call, so it does not count: 3 models acted.
    assert.equal((await getStats(db, request_id)).models, 3);
  });

  it("falls back from Llama to Luna on a text reply, and on a timeout", async () => {
    for (const [override, reason] of [
      [chatty, "ended without plan_route"],
      [hang, "timeout after 0.2 s"],
    ] as const) {
      await freshDb();
      const { request_id } = await intake(LIVE_LETTER);
      await runRequest(request_id, deps({ "logistics:llama": override }).deps);
      const logistics = (await tasksOf(request_id)).find(
        (t) => t.lane === "logistics",
      );
      assert.equal(logistics?.status, "done");
      assert.equal(logistics?.model, "luna");
      const fallback = (await eventsOf(request_id)).find(
        (e) => e.action === "model_fallback",
      );
      assert.deepEqual(fallback?.result, { reason });
    }
  });

  it("starts the card lane on Sol when XAI_API_KEY is missing", async () => {
    const { request_id } = await intake(LIVE_LETTER);
    const { deps: d, client } = deps(
      {},
      { missingKey: (m) => (m === "grok" ? "XAI_API_KEY not set" : null) },
    );
    await runRequest(request_id, d);
    const events = (await eventsOf(request_id)).filter(
      (e) => e.lane === "card",
    );
    assert.deepEqual(
      events.slice(0, 2).map((e) => e.action),
      ["model_fallback", "lane_started"],
    );
    assert.deepEqual(events[0]?.result, { reason: "XAI_API_KEY not set" });
    assert.ok(!client.calls.some((c) => c.model === "grok"));
    assert.equal((await getStats(db, request_id)).models, 3);
  });

  it("delivers without a failed lane and names it", async () => {
    const { request_id } = await intake(LIVE_LETTER);
    const { deps: d, delivered } = deps({ finance: chatty });
    await runRequest(request_id, d);
    const tasks = await tasksOf(request_id);
    assert.deepEqual(
      tasks.map((t) => [t.lane, t.status]),
      [
        ["stock", "done"],
        ["card", "done"],
        ["logistics", "done"],
        ["finance", "failed"],
      ],
    );
    assert.equal(tasks[3]?.error, "ended without book_cost and record_check");
    assert.deepEqual(delivered, [request_id]);
    const deliverEvent = (await eventsOf(request_id)).find(
      (e) => e.action === "deliver",
    );
    assert.deepEqual((deliverEvent?.result as { missing: string[] }).missing, [
      "finance",
    ]);
    const request = await db
      .selectFrom("requests")
      .select("status")
      .where("id", "=", request_id)
      .executeTakeFirstOrThrow();
    assert.equal(request.status, "delivered");
  });

  it("stops at judged for a naughty letter", async () => {
    const { request_id } = await intake(LIVE_LETTER);
    let turns = 0;
    const naughty: Override = (req) => {
      turns++;
      const name = turns === 1 ? "get_request" : "set_verdict";
      const args =
        turns === 1
          ? { request_id }
          : { request_id, verdict: "naughty", reason: "[[CHILD_7]] was rude" };
      void req;
      return {
        content: null,
        tool_calls: [
          { id: `n${turns}`, name, arguments: JSON.stringify(args) },
        ],
      };
    };
    const { deps: d, delivered } = deps({ hq: naughty });
    await runRequest(request_id, d);
    const request = await db
      .selectFrom("requests")
      .selectAll()
      .where("id", "=", request_id)
      .executeTakeFirstOrThrow();
    assert.deepEqual([request.status, request.verdict], ["judged", "naughty"]);
    assert.equal(turns, 2);
    assert.deepEqual(await tasksOf(request_id), []);
    assert.deepEqual(delivered, []);
    assert.equal((await eventsOf(request_id)).at(-1)?.action, "lane_done");
  });

  it("fails the request when HQ fails", async () => {
    const { request_id } = await intake(LIVE_LETTER);
    await runRequest(request_id, deps({ hq: chatty }).deps);
    const request = await db
      .selectFrom("requests")
      .select("status")
      .where("id", "=", request_id)
      .executeTakeFirstOrThrow();
    assert.equal(request.status, "failed");
    const last = (await eventsOf(request_id)).at(-1);
    assert.deepEqual(
      [last?.action, last?.ok, last?.result],
      [
        "lane_failed",
        false,
        { reason: "ended without set_verdict and create_order" },
      ],
    );
  });

  it("turns a crash in HQ into a normal HQ failure", async () => {
    const { request_id } = await intake(LIVE_LETTER);
    // A reply without tool_calls crashes inside the loop, not in the client.
    const broken: Override = () => ({ content: "?" }) as unknown as ChatTurn;
    await runRequest(request_id, deps({ hq: broken }).deps);
    const request = await db
      .selectFrom("requests")
      .select("status")
      .where("id", "=", request_id)
      .executeTakeFirstOrThrow();
    assert.equal(request.status, "failed");
    const last = (await eventsOf(request_id)).at(-1);
    assert.deepEqual(
      [last?.action, last?.lane, last?.ok, last?.result],
      ["lane_failed", "hq", false, { reason: "internal error" }],
    );
  });

  it("fails open lanes and the request when the run throws after HQ", async () => {
    const { request_id } = await intake(LIVE_LETTER);
    const { deps: d } = deps(
      {},
      {
        // A lane still in flight when something after HQ throws.
        deliver: async (id) => {
          await db
            .updateTable("tasks")
            .set({ status: "running" })
            .where("request_id", "=", id)
            .where("lane", "=", "card")
            .execute();
          throw new Error("boom");
        },
      },
    );
    await runRequest(request_id, d); // resolves: nothing escapes

    const request = await db
      .selectFrom("requests")
      .select("status")
      .where("id", "=", request_id)
      .executeTakeFirstOrThrow();
    assert.equal(request.status, "failed");
    const card = (await tasksOf(request_id)).find((t) => t.lane === "card");
    assert.deepEqual([card?.status, card?.error], ["failed", "internal error"]);
    const events = await eventsOf(request_id);
    const tail = events.slice(-2);
    assert.deepEqual(
      tail.map((e) => [e.action, e.lane, e.ok, e.result]),
      [
        ["deliver", null, false, { error: "deliver failed" }],
        ["lane_failed", "card", false, { reason: "internal error" }],
      ],
    );
    assert.equal(await countNamesSeen(db, request_id), 0);
  });

  it("never stores a provider error that echoes a real value", async () => {
    const { request_id } = await intake(LIVE_LETTER);
    const { deps: d } = deps({
      "card:grok": () => {
        throw Object.assign(new Error("Bad request: Dear Peter Theil"), {
          status: 400,
        });
      },
    });
    await runRequest(request_id, d);
    const fallback = (await eventsOf(request_id)).find(
      (e) => e.action === "model_fallback",
    );
    assert.deepEqual(fallback?.result, { reason: "provider error" });
    assert.equal(await countNamesSeen(db, request_id), 0);
  });

  it("fails in-flight work on restart", async () => {
    // HQ ordered through the tool layer; then the process "dies" with one lane running.
    const { request_id } = await intake(LIVE_LETTER);
    const hq: RunContext = {
      request_id,
      task_id: null,
      org_id: "santa-hq",
      lane: "hq",
      agent: "Santa HQ agent",
      model: "sol",
      fallback_from: null,
    };
    const tools: ToolName[] = ["get_request", "set_verdict", "create_order"];
    await callTool(hq, tools, "get_request", JSON.stringify({ request_id }));
    await callTool(
      hq,
      tools,
      "set_verdict",
      JSON.stringify({ request_id, verdict: "nice", reason: "kind" }),
    );
    await callTool(
      hq,
      tools,
      "create_order",
      JSON.stringify({ request_id, item_id: "robot-army" }),
    );
    await db
      .updateTable("tasks")
      .set({ status: "running" })
      .where("request_id", "=", request_id)
      .where("lane", "=", "card")
      .execute();

    assert.equal(await recoverInterruptedRuns(), 1);
    const tasks = await tasksOf(request_id);
    assert.ok(
      tasks.every(
        (t) => t.status === "failed" && t.error === "runtime restarted",
      ),
    );
    const failed = (await eventsOf(request_id)).filter(
      (e) => e.action === "lane_failed",
    );
    assert.equal(failed.length, 4);
    const request = await db
      .selectFrom("requests")
      .select("status")
      .where("id", "=", request_id)
      .executeTakeFirstOrThrow();
    assert.equal(request.status, "failed");
    assert.equal(await recoverInterruptedRuns(), 0);
  });
});
