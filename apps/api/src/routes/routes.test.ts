import { db, freshDb } from "../test/db";
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import type { FastifyInstance } from "fastify";
import type { EventsResponse, RequestRow, Stats, Task } from "@repo/contract";
import { buildApp } from "../app";
import { LIVE_LETTER, LIVE_TOKENS } from "../test/fixtures";

const INTAKE = "test-intake-secret";
const VIEWER = "test-viewer-secret";

describe("HTTP: intake, reveal and polling", () => {
  let app: FastifyInstance;
  const started: number[] = [];

  before(async () => {
    process.env.INTAKE_SECRET = INTAKE;
    process.env.VIEWER_SECRET = VIEWER;
    app = await buildApp({ startRequest: (id) => started.push(id) });
  });
  beforeEach(async () => {
    started.length = 0;
    await freshDb();
  });
  after(async () => {
    await app.close();
    await db.destroy();
  });

  const postIntake = (body: unknown, key: string | null = INTAKE) =>
    app.inject({
      method: "POST",
      url: "/intake",
      headers: key ? { "x-intake-key": key } : {},
      payload: body as object,
    });

  it("POST /intake tokenises, writes events and starts the run", async () => {
    const res = await postIntake(LIVE_LETTER);
    assert.equal(res.statusCode, 201);
    const body = res.json();
    assert.deepEqual(body, {
      request_id: 1,
      subject_token: "[[CHILD_7]]",
      text_with_tokens: LIVE_TOKENS,
    });
    assert.deepEqual(started, [1]);
    assert.ok(!res.body.includes("Peter"));
  });

  it("POST /intake: 401 without the key, writes nothing; 503 unset; 400 without echo", async () => {
    assert.equal((await postIntake(LIVE_LETTER, null)).statusCode, 401);
    assert.equal((await postIntake(LIVE_LETTER, "wrong")).statusCode, 401);
    const count = await db
      .selectFrom("requests")
      .select(db.fn.countAll().as("n"))
      .executeTakeFirstOrThrow();
    assert.equal(Number(count.n), 0);
    assert.deepEqual(started, []);

    const bad = await postIntake({
      ...LIVE_LETTER,
      entities: [{ text: "Peter", type: "PERSON", start: 0, end: 5 }],
    });
    assert.equal(bad.statusCode, 400);
    assert.match(bad.json().error, /entities\[0\]\.type/);
    assert.ok(!bad.body.includes("Peter"));

    delete process.env.INTAKE_SECRET;
    try {
      assert.equal((await postIntake(LIVE_LETTER)).statusCode, 503);
    } finally {
      process.env.INTAKE_SECRET = INTAKE;
    }
  });

  it('POST /intake with a broken body says only "invalid body"', async () => {
    const res = await app.inject({
      method: "POST",
      url: "/intake",
      headers: { "x-intake-key": INTAKE, "content-type": "application/json" },
      payload: '{"text": "Dear Santa, I am Peter Theil',
    });
    assert.equal(res.statusCode, 400);
    assert.deepEqual(res.json(), { error: "invalid body" });
    const wrongType = await app.inject({
      method: "POST",
      url: "/intake",
      headers: { "x-intake-key": INTAKE, "content-type": "text/x-letter" },
      payload: "Peter Theil",
    });
    assert.equal(wrongType.statusCode, 415);
    assert.deepEqual(wrongType.json(), { error: "invalid body" });
  });

  it("POST /reveal returns real values only with the viewer key", async () => {
    await postIntake(LIVE_LETTER);
    const payload = { tokens: ["[[CHILD_7]]", "[[CITY_9]]"] };
    const ok = await app.inject({
      method: "POST",
      url: "/reveal",
      headers: { "x-viewer-key": VIEWER },
      payload,
    });
    assert.equal(ok.statusCode, 200);
    assert.deepEqual(ok.json(), {
      values: { "[[CHILD_7]]": "Peter Theil", "[[CITY_9]]": null },
    });
    const denied = await app.inject({
      method: "POST",
      url: "/reveal",
      payload,
    });
    assert.equal(denied.statusCode, 401);
    const bad = await app.inject({
      method: "POST",
      url: "/reveal",
      headers: { "x-viewer-key": VIEWER },
      payload: { tokens: ["Child_7"] },
    });
    assert.equal(bad.statusCode, 400);
  });

  it("polling endpoints return tokens only, with an incremental event cursor", async () => {
    await postIntake(LIVE_LETTER);

    const requests = await app.inject({ url: "/requests" });
    assert.equal(requests.statusCode, 200);
    assert.equal(requests.headers["cache-control"], "no-store");
    const [request] = requests.json() as RequestRow[];
    assert.equal(request?.subject_token, "[[CHILD_7]]");
    assert.equal(request?.zone, "US-East");
    assert.ok(!requests.body.includes("Peter"));

    const page = (
      await app.inject({ url: "/events?since=0" })
    ).json() as EventsResponse;
    assert.deepEqual(
      page.events.map((e) => e.action),
      ["capture_received", "raw_deleted", "anonymised"],
    );
    const again = (
      await app.inject({ url: `/events?since=${page.cursor}` })
    ).json() as EventsResponse;
    assert.deepEqual(again, { events: [], cursor: page.cursor });

    const tasks = (
      await app.inject({ url: "/tasks?request_id=1" })
    ).json() as Task[];
    assert.deepEqual(tasks, []);

    const stats = (
      await app.inject({ url: "/stats?request_id=1" })
    ).json() as Stats;
    assert.deepEqual(stats, {
      request_id: 1,
      organisations: 1,
      models: 0,
      actions: 0,
      names_seen: 0,
    });
    const unknown = (
      await app.inject({ url: "/stats?request_id=99" })
    ).json() as Stats;
    assert.deepEqual(unknown, {
      request_id: 99,
      organisations: 0,
      models: 0,
      actions: 0,
      names_seen: 0,
    });

    const orgs = (await app.inject({ url: "/orgs" })).json() as {
      id: string;
    }[];
    assert.deepEqual(
      orgs.map((o) => o.id),
      [
        "santa-hq",
        "workshop-prague",
        "workshop-rovaniemi",
        "card-contractor",
        "reindeer-co",
        "mrs-claus-finance",
      ],
    );
    const stock = (await app.inject({ url: "/stock" })).json() as {
      org_id: string;
      item_id: string;
      qty: number;
    }[];
    assert.deepEqual(
      stock
        .filter((s) => s.item_id === "robot-army")
        .map((s) => [s.org_id, s.qty]),
      [
        ["workshop-prague", 0],
        ["workshop-rovaniemi", 3],
      ],
    );
    assert.deepEqual((await app.inject({ url: "/transfers" })).json(), []);
    assert.deepEqual((await app.inject({ url: "/alerts" })).json(), []);
  });

  it("rejects bad query parameters with 400", async () => {
    for (const url of [
      "/requests?limit=abc",
      "/requests?limit=0",
      "/events?since=-1",
      "/tasks",
      "/stats?request_id=x",
    ]) {
      const res = await app.inject({ url });
      assert.equal(res.statusCode, 400, url);
      assert.ok(res.json().error, url);
    }
  });
});
