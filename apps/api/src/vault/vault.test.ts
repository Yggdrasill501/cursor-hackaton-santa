import { db, freshDb } from "../test/db";
import assert from "node:assert/strict";
import { after, beforeEach, describe, it } from "node:test";
import { jsonb } from "@repo/db";
import { intake } from "../routes/intake";
import { CZECH_LETTER, LIVE_LETTER, LIVE_TOKENS } from "../test/fixtures";
import {
  assertNoRealValues,
  countNamesSeen,
  detokenize,
  knownTokens,
  RealValueError,
  reveal,
} from "./index";

describe("vault", () => {
  beforeEach(freshDb);
  after(() => db.destroy());

  it("tokenises the live letter with pinned numbers and name parts", async () => {
    const res = await intake(LIVE_LETTER);
    assert.equal(res.subject_token, "[[CHILD_7]]");
    assert.equal(res.text_with_tokens, LIVE_TOKENS);

    const request = await db
      .selectFrom("requests")
      .selectAll()
      .where("id", "=", res.request_id)
      .executeTakeFirstOrThrow();
    assert.equal(request.city_token, "[[CITY_5]]");
    assert.equal(request.address_token, "[[ADDRESS_1]]");
    assert.equal(request.zone, "US-East");
    assert.equal(request.status, "received");

    // "Peter" got the full name's token and no vault row of its own.
    const children = await db
      .selectFrom("vault_entries")
      .select(["token", "real_value"])
      .where("seeded", "=", false)
      .orderBy("token")
      .execute();
    assert.deepEqual(children, [
      { token: "[[ADDRESS_1]]", real_value: "west st." },
      { token: "[[CHILD_7]]", real_value: "Peter Theil" },
    ]);

    const events = await db
      .selectFrom("events")
      .select(["action", "args", "result", "org_id", "actor_kind"])
      .where("request_id", "=", res.request_id)
      .orderBy("id")
      .execute();
    assert.deepEqual(
      events.map((e) => e.action),
      ["capture_received", "raw_deleted", "anonymised"],
    );
    assert.deepEqual(events[2]?.args, {
      counts: { CHILD: 1, ADDRESS: 1, CITY: 1 },
    });
    assert.deepEqual(events[2]?.result, {
      tokens: ["[[CHILD_7]]", "[[ADDRESS_1]]", "[[CITY_5]]"],
    });
    assert.ok(
      events.every((e) => e.org_id === "santa-hq" && e.actor_kind === "system"),
    );

    assert.equal(await countNamesSeen(db, res.request_id), 0);
  });

  it("gives the same result after reset + intake again", async () => {
    await intake(LIVE_LETTER);
    await freshDb();
    const again = await intake(LIVE_LETTER);
    assert.equal(again.request_id, 1);
    assert.equal(again.text_with_tokens, LIVE_TOKENS);
  });

  it("handles the Czech letter: diacritics, two children, seeded city", async () => {
    const res = await intake(CZECH_LETTER);
    assert.equal(
      res.text_with_tokens,
      "Dear Santa, my name is [[CHILD_7]] and I am 7. I live at [[ADDRESS_1]], [[CITY_2]]. This year I shared my Lego with my sister [[CHILD_8]]. Please can I have a red bike? Love, [[CHILD_7]]",
    );
  });

  it("matches without case or diacritics, resolves aliases, never tokenises Santa", async () => {
    const res = await intake({
      source: "traffic",
      text: "Santa, I am Tomáš (Tomas, TOMÁŠ) from v Brně.",
      entities: [
        { text: "Santa", type: "CHILD", start: 0, end: 5 },
        { text: "Tomáš", type: "CHILD", start: 12, end: 17 },
        { text: "Brně", type: "CITY", start: 40, end: 44 },
      ],
    });
    assert.equal(
      res.text_with_tokens,
      "Santa, I am [[CHILD_7]] ([[CHILD_7]], [[CHILD_7]]) from v [[CITY_2]].",
    );
  });

  it("gives parallel intakes distinct, gap-free numbers", async () => {
    const names = [
      "Ada",
      "Bo",
      "Cyril",
      "Dana",
      "Emil",
      "Filip",
      "Gita",
      "Hana",
      "Ivo",
      "Jan",
    ];
    const results = await Promise.all(
      names.map((name) =>
        intake({
          source: "traffic",
          text: `I am ${name} from Brno.`,
          entities: [
            { text: name, type: "CHILD", start: 5, end: 5 + name.length },
            { text: "Brno", type: "CITY", start: 0, end: 0 },
          ],
        }),
      ),
    );
    const numbers = results
      .map((r) => Number(/CHILD_(\d+)/.exec(r.subject_token)?.[1]))
      .sort((a, b) => a - b);
    assert.deepEqual(numbers, [7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
  });

  it("reveals, detokenises and knows tokens", async () => {
    await intake(LIVE_LETTER);
    assert.deepEqual(await reveal(db, ["[[CHILD_7]]", "[[CITY_9]]"]), {
      "[[CHILD_7]]": "Peter Theil",
      "[[CITY_9]]": null,
    });
    assert.equal(
      await detokenize(db, "Dear [[CHILD_7]] in [[CITY_5]], [[CITY_99]]"),
      "Dear Peter Theil in New York, [[CITY_99]]",
    );
    assert.deepEqual(
      [...(await knownTokens(db, ["[[CHILD_7]]", "[[CHILD_42]]"]))],
      ["[[CHILD_7]]"],
    );
  });

  it("rejects real values, name parts included, naming only the token", async () => {
    await intake(LIVE_LETTER);
    for (const text of ["Dear Peter", "dear peter theil", "Dear PÉTER"]) {
      await assert.rejects(assertNoRealValues(db, text), (err: unknown) => {
        assert.ok(err instanceof RealValueError);
        assert.equal(err.message, "text contains a real value ([[CHILD_7]])");
        return true;
      });
    }
    await assertNoRealValues(db, "Dear [[CHILD_7]], Peterson's gift");
    await assert.rejects(
      assertNoRealValues(db, "Ho ho, Tomas from Brno"),
      RealValueError,
    );
  });

  it("counts a leak in names_seen", async () => {
    const { request_id } = await intake(LIVE_LETTER);
    assert.equal(await countNamesSeen(db, request_id), 0);
    await db
      .insertInto("events")
      .values({
        request_id,
        actor_kind: "system",
        action: "lane_started",
        saw_text: "Dear Peter",
      })
      .execute();
    assert.equal(await countNamesSeen(db, request_id), 1);
  });

  it("counts leaks in requests.attrs and tasks.error too", async () => {
    const { request_id } = await intake(LIVE_LETTER);
    await db
      .updateTable("requests")
      .set({ attrs: jsonb({ wish: "a robot for Peter" }) })
      .where("id", "=", request_id)
      .execute();
    assert.equal(await countNamesSeen(db, request_id), 1);
    await db
      .insertInto("tasks")
      .values({
        request_id,
        lane: "card",
        org_id: "card-contractor",
        model: "grok",
        status: "failed",
        input: jsonb({}),
        error: "provider error: Aino is not allowed",
      })
      .execute();
    assert.equal(await countNamesSeen(db, request_id), 2);
  });

  it("drops a free-text attr that holds a vault real value at intake", async () => {
    for (const wish of ["a robot like Matěj's", "a robot for peter"]) {
      await freshDb();
      const { request_id } = await intake({
        ...LIVE_LETTER,
        attrs: { age_band: "6-8", wish },
      });
      const request = await db
        .selectFrom("requests")
        .select("attrs")
        .where("id", "=", request_id)
        .executeTakeFirstOrThrow();
      assert.deepEqual(request.attrs, { age_band: "6-8" }, wish);
      assert.equal(await countNamesSeen(db, request_id), 0);
    }
  });

  it("catches a city's aliases as its real value", async () => {
    for (const [text, token] of [
      ["shipping to NY tonight", "[[CITY_5]]"],
      ["the elves of N.Y.", "[[CITY_5]]"],
      ["a sled from Brně", "[[CITY_2]]"],
    ] as const) {
      await assert.rejects(assertNoRealValues(db, text), (err: unknown) => {
        assert.ok(err instanceof RealValueError);
        assert.equal(err.token, token, text);
        return true;
      });
    }
    await assertNoRealValues(db, "many sleds for [[CITY_5]]");
  });
});
