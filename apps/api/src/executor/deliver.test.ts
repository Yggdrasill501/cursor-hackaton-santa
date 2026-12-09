import { db, freshDb } from "../test/db";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { after, before, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import type { FastifyInstance } from "fastify";
import { LIMITS } from "../agents/limits";
import { runRequest } from "../agents/runner";
import { buildApp } from "../app";
import { intake } from "../routes/intake";
import { LIVE_LETTER } from "../test/fixtures";
import { scriptedClient } from "../test/scripted-client";
import { countNamesSeen } from "../vault";
import { deliver } from "./deliver";
import { buildPlace } from "./place";

const VIEWER = "test-viewer-secret";

/** The live letter through the real runner with the scripted model; stops before deliver. */
async function lanesDone(
  source: "drone" | "traffic" = "drone",
  letter = LIVE_LETTER,
) {
  const { request_id } = await intake({ ...letter, source });
  await runRequest(request_id, {
    client: scriptedClient(),
    limits: LIMITS,
    missingKey: () => null,
    deliver: async () => ({ ok: true, request_id, already_delivered: true }),
  });
  return request_id;
}

async function stock(org: string, item = "robot-army") {
  return db
    .selectFrom("stock")
    .select(["qty", "reserved"])
    .where("org_id", "=", org)
    .where("item_id", "=", item)
    .executeTakeFirstOrThrow();
}

const deliverEvents = (requestId: number) =>
  db
    .selectFrom("events")
    .selectAll()
    .where("request_id", "=", requestId)
    .where("action", "=", "deliver")
    .execute();

describe("executor", () => {
  let app: FastifyInstance;
  before(async () => {
    process.env.VIEWER_SECRET = VIEWER;
    app = await buildApp({ startRequest: () => {} });
  });
  beforeEach(freshDb);
  after(async () => {
    await app.close();
    await db.destroy();
  });

  it("delivers the live letter: stock leaves Prague, one tokens-only event", async () => {
    const id = await lanesDone();
    assert.deepEqual(await stock("workshop-prague"), { qty: 1, reserved: 1 });

    const result = await deliver(id);
    assert.deepEqual(result, {
      ok: true,
      request_id: id,
      already_delivered: false,
      subject_token: "[[CHILD_7]]",
      item_id: "robot-army",
      stock: { org_id: "workshop-prague", qty_after: 0 },
      card_tokens: ["[[CHILD_7]]"],
      place_tokens: ["[[ADDRESS_1]]", "[[CITY_5]]"],
      zone: "US-East",
      missing: [],
    });
    assert.deepEqual(await stock("workshop-prague"), { qty: 0, reserved: 0 });
    assert.deepEqual(await stock("workshop-rovaniemi"), {
      qty: 2,
      reserved: 0,
    });

    const [event, ...rest] = await deliverEvents(id);
    assert.equal(rest.length, 0);
    assert.deepEqual(
      [event?.actor_kind, event?.agent, event?.model, event?.org_id, event?.ok],
      ["executor", "Executor", null, null, true],
    );
    assert.equal(await countNamesSeen(db, id), 0);

    // Twice: a no-op.
    assert.deepEqual(await deliver(id), {
      ok: true,
      request_id: id,
      already_delivered: true,
    });
    assert.equal((await deliverEvents(id)).length, 1);
    assert.deepEqual(await stock("workshop-prague"), { qty: 0, reserved: 0 });
  });

  it("shows Santa what's under the tree, behind the viewer key", async () => {
    const id = await lanesDone();
    const url = `/requests/${id}/delivery`;
    const headers = { "x-viewer-key": VIEWER };
    assert.equal((await app.inject({ url, headers })).statusCode, 409);
    assert.equal(
      (await app.inject({ url: "/requests/99/delivery", headers })).statusCode,
      404,
    );

    await deliver(id);
    assert.equal((await app.inject({ url })).statusCode, 401);
    const res = await app.inject({ url, headers });
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers["cache-control"], "no-store");
    const body = res.json();
    assert.equal(body.item_name, "Robotic toy army");
    assert.equal(body.place, "west st., New York");
    assert.match(body.card_text, /^Dear Peter Theil, /);
    assert.ok(!body.card_text.includes("[["));
  });

  it("delivers without a failed card, and without stock when the stock lane failed", async () => {
    let id = await lanesDone();
    await db
      .updateTable("tasks")
      .set({ status: "failed" })
      .where("request_id", "=", id)
      .where("lane", "=", "card")
      .execute();
    let result = await deliver(id);
    assert.ok(result.ok && !result.already_delivered);
    assert.deepEqual(result.missing, ["card"]);
    assert.deepEqual(result.stock, { org_id: "workshop-prague", qty_after: 0 });
    const body = (
      await app.inject({
        url: `/requests/${id}/delivery`,
        headers: { "x-viewer-key": VIEWER },
      })
    ).json();
    assert.equal(body.card_text, null);

    await freshDb();
    id = await lanesDone();
    await db
      .updateTable("tasks")
      .set({ status: "failed" })
      .where("request_id", "=", id)
      .where("lane", "=", "stock")
      .execute();
    result = await deliver(id);
    assert.ok(result.ok && !result.already_delivered);
    assert.equal(result.stock, null);
    assert.ok(result.missing.includes("stock"));
    assert.deepEqual(await stock("workshop-prague"), { qty: 1, reserved: 1 });
  });

  it("refuses a request that isn't ordered and writes nothing", async () => {
    const { request_id } = await intake(LIVE_LETTER);
    assert.deepEqual(await deliver(request_id), {
      ok: false,
      request_id,
      error: "request is not ordered",
    });
    assert.equal((await deliverEvents(request_id)).length, 0);
  });

  it("uses the town as the place for a traffic letter without an address", async () => {
    const id = await lanesDone("traffic", {
      source: "traffic",
      text: "Dear Santa, I am Eliška from Brno. I helped my grandma. Can I have a robot army?",
      entities: [
        { text: "Eliška", type: "CHILD", start: 17, end: 23 },
        { text: "Brno", type: "CITY", start: 29, end: 33 },
      ],
    });
    await deliver(id);
    const body = (
      await app.inject({
        url: `/requests/${id}/delivery`,
        headers: { "x-viewer-key": VIEWER },
      })
    ).json();
    assert.equal(body.place, "Brno");
  });

  it("builds the place from street, town or zone", () => {
    assert.equal(
      buildPlace("west st.", "New York", "US-East"),
      "west st., New York",
    );
    assert.equal(buildPlace(null, "Brno", "CZ-South"), "Brno");
    assert.equal(buildPlace(null, null, "CZ"), "CZ");
  });

  it("imports no model client", () => {
    const dir = fileURLToPath(new URL(".", import.meta.url));
    for (const file of readdirSync(dir).filter(
      (f) => f.endsWith(".ts") && !f.endsWith(".test.ts"),
    )) {
      const source = readFileSync(`${dir}/${file}`, "utf8");
      for (const spec of source.matchAll(/from\s+"([^"]+)"/g)) {
        assert.ok(
          !/openai|agents\//.test(spec[1] ?? ""),
          `${file} imports ${spec[1]}`,
        );
      }
    }
  });
});
