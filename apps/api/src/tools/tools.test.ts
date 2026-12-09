import { db, freshDb } from "../test/db";
import assert from "node:assert/strict";
import { after, beforeEach, describe, it } from "node:test";
import {
  normalizeValue,
  type OrgId,
  type TaskLane,
  type ToolName,
} from "@repo/contract";
import { VAULT_SEED } from "@repo/db";
import { intake } from "../routes/intake";
import { LIVE_LETTER } from "../test/fixtures";
import { countNamesSeen } from "../vault";
import { callTool, type RunContext } from "./index";
import { ROUTE_MAP } from "./route-map";

const ctx = (
  request_id: number,
  lane: RunContext["lane"],
  org_id: OrgId,
  agent: string,
  task_id: number | null = null,
): RunContext => ({
  request_id,
  task_id,
  org_id,
  lane,
  agent,
  model: "sol",
  fallback_from: null,
});

const call = (
  c: RunContext,
  allowed: ToolName[],
  name: string,
  args: unknown,
) =>
  callTool(
    c,
    allowed,
    name,
    typeof args === "string" ? args : JSON.stringify(args),
  );

const HQ_TOOLS: ToolName[] = ["get_request", "set_verdict", "create_order"];
const PRAGUE_TOOLS: ToolName[] = [
  "check_stock",
  "propose_transfer",
  "reserve_item",
];

async function events(requestId: number) {
  return db
    .selectFrom("events")
    .selectAll()
    .where("request_id", "=", requestId)
    .where("actor_kind", "!=", "system")
    .orderBy("id")
    .execute();
}

async function stockOf(org: string, item: string) {
  return db
    .selectFrom("stock")
    .select(["qty", "reserved"])
    .where("org_id", "=", org)
    .where("item_id", "=", item)
    .executeTakeFirst();
}

/** Intake + HQ through the tool layer: judged nice, robot army ordered. */
async function orderedRequest(source: "drone" | "traffic" = "drone") {
  const { request_id } = await intake({ ...LIVE_LETTER, source });
  const hq = ctx(request_id, "hq", "santa-hq", "Santa HQ agent");
  assert.equal(
    (await call(hq, HQ_TOOLS, "get_request", { request_id })).ok,
    true,
  );
  assert.equal(
    (
      await call(hq, HQ_TOOLS, "set_verdict", {
        request_id,
        verdict: "nice",
        reason: "[[CHILD_7]] was nice",
      })
    ).ok,
    true,
  );
  const order = await call(hq, HQ_TOOLS, "create_order", {
    request_id,
    item_id: "robot-army",
  });
  assert.ok(order.ok);
  const task_ids = (order.data as { task_ids: Record<TaskLane, number> })
    .task_ids;
  return { request_id, task_ids };
}

describe("tool layer", () => {
  beforeEach(freshDb);
  after(() => db.destroy());

  it("runs HQ: get_request, set_verdict, create_order with four briefs", async () => {
    const { request_id, task_ids } = await orderedRequest();
    const request = await db
      .selectFrom("requests")
      .selectAll()
      .where("id", "=", request_id)
      .executeTakeFirstOrThrow();
    assert.equal(request.status, "ordered");
    assert.equal(request.verdict, "nice");
    assert.equal(request.item_id, "robot-army");

    const tasks = await db
      .selectFrom("tasks")
      .selectAll()
      .where("request_id", "=", request_id)
      .orderBy("id")
      .execute();
    assert.deepEqual(
      tasks.map((t) => [t.lane, t.org_id, t.model, t.status]),
      [
        ["stock", "workshop-prague", "sol", "queued"],
        ["card", "card-contractor", "grok", "queued"],
        ["logistics", "reindeer-co", "llama", "queued"],
        ["finance", "mrs-claus-finance", "luna", "queued"],
      ],
    );
    assert.deepEqual(Object.keys(task_ids).sort(), [
      "card",
      "finance",
      "logistics",
      "stock",
    ]);
    assert.deepEqual(tasks[2]?.input, {
      request_id,
      item_name: "Robotic toy army",
      zone: "US-East",
      window: "2026-12-24T18:00/2026-12-25T06:00",
    });
    // Only HQ and the card lane see the letter.
    assert.ok(!JSON.stringify(tasks[0]?.input).includes("text_with_tokens"));
    assert.ok(JSON.stringify(tasks[1]?.input).includes("[[CHILD_7]]"));

    const evs = await events(request_id);
    assert.deepEqual(
      evs.map((e) => [e.action, e.ok]),
      [
        ["get_request", true],
        ["set_verdict", true],
        ["create_order", true],
      ],
    );
  });

  it("runs traffic letters on luna", async () => {
    const { request_id } = await orderedRequest("traffic");
    const tasks = await db
      .selectFrom("tasks")
      .select("model")
      .where("request_id", "=", request_id)
      .execute();
    assert.deepEqual(
      tasks.map((t) => t.model),
      ["luna", "luna", "luna", "luna"],
    );
  });

  it("rejects a tool from another lane, bad JSON, bad schema and a foreign request_id, one event each", async () => {
    const { request_id, task_ids } = await orderedRequest();
    const card = ctx(
      request_id,
      "card",
      "card-contractor",
      "Card contractor agent",
      task_ids.card,
    );
    const before = (await events(request_id)).length;

    const wrongLane = await call(card, ["write_card"], "reserve_item", {
      request_id,
      item_id: "robot-army",
    });
    assert.deepEqual(wrongLane, {
      ok: false,
      error: "tool reserve_item not available to Card contractor agent",
    });
    const badJson = await call(card, ["write_card"], "write_card", "{not json");
    assert.deepEqual(badJson, {
      ok: false,
      error: "arguments are not valid JSON",
    });
    const badSchema = await call(card, ["write_card"], "write_card", {
      request_id,
      text: "hi",
    });
    assert.equal(badSchema.ok, false);
    const foreign = await call(card, ["write_card"], "write_card", {
      request_id: request_id + 1,
      text_with_tokens: "Dear [[CHILD_7]]",
    });
    assert.deepEqual(foreign, {
      ok: false,
      error: `request_id must be ${request_id}, the request in your brief`,
    });

    const evs = await events(request_id);
    assert.equal(evs.length - before, 4);
    assert.ok(
      evs
        .slice(before)
        .every((e) => e.ok === false && e.actor_kind === "agent"),
    );
    assert.deepEqual(evs[before + 1]?.args, { raw: "{not json" });
  });

  it("rejects real values and logs them as [rejected]", async () => {
    const { request_id, task_ids } = await orderedRequest();
    const card = ctx(
      request_id,
      "card",
      "card-contractor",
      "Card contractor agent",
      task_ids.card,
    );
    const res = await call(card, ["write_card"], "write_card", {
      request_id,
      text_with_tokens: "Dear [[CHILD_7]] (Peter), enjoy your robots!",
    });
    assert.equal(res.ok, false);
    assert.match(
      !res.ok ? res.error : "",
      /^text_with_tokens contains a real value \(\[\[CHILD_7\]\]\)/,
    );

    const last = (await events(request_id)).at(-1);
    assert.deepEqual(last?.args, {
      request_id,
      text_with_tokens: "[rejected]",
    });
    // Unparseable arguments are checked too.
    await call(
      card,
      ["write_card"],
      "write_card",
      '{"text_with_tokens": "Dear Peter Theil',
    );
    assert.deepEqual((await events(request_id)).at(-1)?.args, {
      raw: "[rejected]",
    });

    const task = await db
      .selectFrom("tasks")
      .select("output")
      .where("id", "=", task_ids.card)
      .executeTakeFirstOrThrow();
    assert.equal(task.output, null);
    assert.equal(await countNamesSeen(db, request_id), 0);
  });

  it("rejects unknown keys and tool names holding real values without echoing them", async () => {
    const { request_id, task_ids } = await orderedRequest();
    const card = ctx(
      request_id,
      "card",
      "card-contractor",
      "Card contractor agent",
      task_ids.card,
    );
    const badKey = await call(card, ["write_card"], "write_card", {
      request_id,
      text_with_tokens: "Dear [[CHILD_7]]",
      "Peter Theil": "hi",
    });
    assert.deepEqual(badKey, {
      ok: false,
      error: 'unknown argument "[rejected]"',
    });
    assert.deepEqual((await events(request_id)).at(-1)?.args, {
      request_id,
      text_with_tokens: "Dear [[CHILD_7]]",
      "[rejected]": "hi",
    });

    const badTool = await call(card, ["write_card"], "write_to_Peter", {});
    assert.deepEqual(badTool, {
      ok: false,
      error:
        "unknown tool; tools available to Card contractor agent: write_card",
    });
    const plain = await call(card, ["write_card"], "send_letter", {});
    assert.equal(plain.ok, false);
    const [rejected, named] = (await events(request_id)).slice(-2);
    assert.deepEqual(
      [rejected?.action, rejected?.args],
      ["unknown_tool", { attempted_tool: "[rejected]" }],
    );
    assert.deepEqual(
      [named?.action, named?.args],
      ["unknown_tool", { attempted_tool: "send_letter" }],
    );
    assert.equal(await countNamesSeen(db, request_id), 0);
  });

  it("moves stock through the Rovaniemi handoff and opens and resolves the alert once", async () => {
    const { request_id, task_ids } = await orderedRequest();
    const prague = ctx(
      request_id,
      "stock",
      "workshop-prague",
      "Workshop Prague agent",
      task_ids.stock,
    );
    const rovaniemi = ctx(
      request_id,
      "stock",
      "workshop-rovaniemi",
      "Workshop Rovaniemi agent",
      task_ids.stock,
    );

    const own = await call(prague, PRAGUE_TOOLS, "check_stock", {
      org_id: "workshop-prague",
      item_query: "robot army",
    });
    assert.deepEqual(own, {
      ok: true,
      data: {
        org_id: "workshop-prague",
        items: [
          { item_id: "robot-army", name: "Robotic toy army", available: 0 },
        ],
      },
    });
    await call(prague, PRAGUE_TOOLS, "check_stock", {
      org_id: "workshop-prague",
      item_query: "robot-army",
    });
    const alerts = await db.selectFrom("alerts").selectAll().execute();
    assert.equal(alerts.length, 1);
    assert.equal(
      alerts[0]?.message,
      "Workshop Prague is out of robotic toy armies",
    );

    const denied = await call(prague, PRAGUE_TOOLS, "check_stock", {
      org_id: "card-contractor",
      item_query: "robot",
    });
    assert.equal(denied.ok, false);
    const partner = await call(prague, PRAGUE_TOOLS, "check_stock", {
      org_id: "workshop-rovaniemi",
      item_query: "robot",
    });
    assert.ok(
      partner.ok && JSON.stringify(partner.data).includes('"available":3'),
    );

    const intoOther = await call(prague, PRAGUE_TOOLS, "propose_transfer", {
      from_org: "workshop-prague",
      to_org: "workshop-rovaniemi",
      item_id: "robot-army",
      qty: 1,
    });
    assert.equal(intoOther.ok, false);
    const tooMany = await call(prague, PRAGUE_TOOLS, "propose_transfer", {
      from_org: "workshop-rovaniemi",
      to_org: "workshop-prague",
      item_id: "robot-army",
      qty: 2,
    });
    assert.equal(tooMany.ok, false);
    const proposed = await call(prague, PRAGUE_TOOLS, "propose_transfer", {
      from_org: "workshop-rovaniemi",
      to_org: "workshop-prague",
      item_id: "robot-army",
      qty: 1,
    });
    assert.ok(proposed.ok);
    const { transfer_id } = proposed.data as { transfer_id: number };

    const tooEarly = await call(prague, PRAGUE_TOOLS, "reserve_item", {
      request_id,
      item_id: "robot-army",
    });
    assert.equal(tooEarly.ok, false);
    const selfAccept = await call(
      prague,
      ["accept_transfer"],
      "accept_transfer",
      { transfer_id },
    );
    assert.equal(selfAccept.ok, false);
    const accepted = await call(
      rovaniemi,
      ["accept_transfer"],
      "accept_transfer",
      { transfer_id },
    );
    assert.deepEqual(accepted, {
      ok: true,
      data: { transfer_id, status: "done" },
    });
    assert.deepEqual(await stockOf("workshop-rovaniemi", "robot-army"), {
      qty: 2,
      reserved: 0,
    });
    assert.deepEqual(await stockOf("workshop-prague", "robot-army"), {
      qty: 1,
      reserved: 0,
    });

    const reserved = await call(prague, PRAGUE_TOOLS, "reserve_item", {
      request_id,
      item_id: "robot-army",
    });
    assert.deepEqual(reserved, {
      ok: true,
      data: {
        org_id: "workshop-prague",
        item_id: "robot-army",
        available_after: 0,
      },
    });
    assert.deepEqual(await stockOf("workshop-prague", "robot-army"), {
      qty: 1,
      reserved: 1,
    });
    const twice = await call(prague, PRAGUE_TOOLS, "reserve_item", {
      request_id,
      item_id: "robot-army",
    });
    assert.equal(twice.ok, false);

    const resolved = await db
      .selectFrom("alerts")
      .select("resolved_at")
      .executeTakeFirstOrThrow();
    assert.ok(resolved.resolved_at);
    const task = await db
      .selectFrom("tasks")
      .select("output")
      .where("id", "=", task_ids.stock)
      .executeTakeFirstOrThrow();
    assert.deepEqual(task.output, {
      reserved_at: "workshop-prague",
      transfer_id,
    });

    const system = await db
      .selectFrom("events")
      .select("action")
      .where("request_id", "=", request_id)
      .where("action", "in", ["alert_opened", "alert_resolved"])
      .orderBy("id")
      .execute();
    assert.deepEqual(
      system.map((e) => e.action),
      ["alert_opened", "alert_resolved"],
    );
  });

  it("writes the card, plans the route and books finance", async () => {
    const { request_id, task_ids } = await orderedRequest();
    const card = ctx(
      request_id,
      "card",
      "card-contractor",
      "Card contractor agent",
      task_ids.card,
    );
    const noChild = await call(card, ["write_card"], "write_card", {
      request_id,
      text_with_tokens: "Dear friend",
    });
    assert.equal(noChild.ok, false);
    const unknown = await call(card, ["write_card"], "write_card", {
      request_id,
      text_with_tokens: "Dear [[CHILD_7]] and [[CHILD_42]]",
    });
    assert.deepEqual(unknown, {
      ok: false,
      error:
        "unknown tokens: [[CHILD_42]]; copy tokens exactly as they appear in your brief",
    });
    // Known to the vault, but from other letters: a seeded child and city.
    const foreign = await call(card, ["write_card"], "write_card", {
      request_id,
      text_with_tokens: "Dear [[CHILD_7]], [[CHILD_1]] in [[CITY_2]] says hi",
    });
    assert.deepEqual(foreign, {
      ok: false,
      error:
        "tokens not in this letter: [[CHILD_1]], [[CITY_2]]; use only tokens from your brief",
    });
    const text =
      "Dear [[CHILD_7]], the elves of [[CITY_5]] built your robotic toy army. Ho ho ho!";
    assert.deepEqual(
      await call(card, ["write_card"], "write_card", {
        request_id,
        text_with_tokens: text,
      }),
      {
        ok: true,
        data: { task_id: task_ids.card },
      },
    );

    const logistics = ctx(
      request_id,
      "logistics",
      "reindeer-co",
      "Reindeer Co. agent",
      task_ids.logistics,
    );
    const window = "2026-12-24T18:00/2026-12-25T06:00";
    const badZone = await call(logistics, ["plan_route"], "plan_route", {
      request_id,
      from_org: "workshop-prague",
      zone: "CZ-South",
      window,
    });
    assert.equal(badZone.ok, false);
    const route = await call(logistics, ["plan_route"], "plan_route", {
      request_id: String(request_id), // small models send numbers as strings
      from_org: "workshop-prague",
      zone: "US-East",
      window,
    });
    assert.ok(route.ok);
    assert.deepEqual((route.data as { hops: string[] }).hops.at(-1), "US-East");

    const finance = ctx(
      request_id,
      "finance",
      "mrs-claus-finance",
      "Mrs Claus Finance agent",
      task_ids.finance,
    );
    const tools: ToolName[] = ["book_cost", "record_check"];
    await call(finance, tools, "record_check", {
      request_id,
      check: "toy_safety",
      passed: false,
    });
    await call(finance, tools, "book_cost", {
      request_id,
      amount_eur: 150,
      memo: "Robot army for [[CHILD_7]]",
    });
    await call(finance, tools, "record_check", {
      request_id,
      check: "toy_safety",
      passed: true,
    });
    const out = await db
      .selectFrom("tasks")
      .select("output")
      .where("id", "=", task_ids.finance)
      .executeTakeFirstOrThrow();
    assert.deepEqual(out.output, {
      cost_eur: 150,
      memo: "Robot army for [[CHILD_7]]",
      checks: [{ check: "toy_safety", passed: true }],
    });
    assert.equal(await countNamesSeen(db, request_id), 0);
  });

  it("keeps vault values out of the route map", () => {
    const hops = JSON.stringify(ROUTE_MAP);
    for (const row of VAULT_SEED) {
      assert.ok(
        !normalizeValue(hops).includes(row.normalized_value),
        row.real_value,
      );
    }
  });
});
