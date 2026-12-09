// Real models, end to end: inserts a drone request that uses seeded tokens only, runs HQ, the
// four lanes and deliver, and prints the event log in display form. Does not reset the database.
//   pnpm --filter @repo/api agents:smoke [wish]
import "../env";
import { displayText, MODELS, type ModelKey } from "@repo/contract";
import { db, jsonb } from "@repo/db";
import { runRequest } from "../agents/runner";
import { missingKey } from "../agents/models";
import { getStats } from "../routes/stats";

const wish = process.argv[2] ?? "Robotic toy army";

for (const model of Object.keys(MODELS) as ModelKey[]) {
  const missing = missingKey(model);
  console.log(`${MODELS[model].label.padEnd(14)} ${missing ?? "ready"}`);
}

const request = await db
  .insertInto("requests")
  .values({
    source: "drone",
    subject_token: "[[CHILD_1]]",
    city_token: "[[CITY_2]]",
    address_token: null,
    zone: "CZ-South",
    text_with_tokens: `Dear Santa, I am [[CHILD_1]] from [[CITY_2]] and I am 7. This year I shared my toys with [[CHILD_2]]. Please can I have a ${wish.toLowerCase()}? Love, [[CHILD_1]]`,
    attrs: jsonb({ age_band: "6-8", wish }),
    status: "received",
  })
  .returning("id")
  .executeTakeFirstOrThrow();

console.log(`\nrequest ${request.id}: ${wish}\n`);
const started = performance.now();
await runRequest(request.id);
const seconds = ((performance.now() - started) / 1000).toFixed(1);

const events = await db
  .selectFrom("events")
  .selectAll()
  .where("request_id", "=", request.id)
  .orderBy("id")
  .execute();
const t0 = events[0]?.ts.getTime() ?? 0;
for (const e of events) {
  const at = ((e.ts.getTime() - t0) / 1000).toFixed(1).padStart(5);
  const who = `${e.agent ?? e.actor_kind}${e.model ? ` (${e.model}${e.fallback_from ? ` ← ${e.fallback_from}` : ""})` : ""}`;
  const detail =
    e.action === "lane_started"
      ? ""
      : displayText(JSON.stringify(e.result)).slice(0, 140);
  console.log(
    `${at}s ${e.ok ? "  " : "✖ "}${who.padEnd(40)} ${e.action.padEnd(16)} ${detail}`,
  );
}

const final = await db
  .selectFrom("requests")
  .select(["status", "verdict", "item_id"])
  .where("id", "=", request.id)
  .executeTakeFirstOrThrow();
const stats = await getStats(db, request.id);
console.log(
  `\n${final.status} (${final.verdict ?? "no verdict"}, ${final.item_id ?? "no item"}) in ${seconds} s · ` +
    `${stats.organisations} organisations · ${stats.models} models · ${stats.actions} actions · ${stats.names_seen} names seen`,
);
await db.destroy();
process.exit(final.status === "delivered" ? 0 : 1);
