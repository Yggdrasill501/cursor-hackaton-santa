import { TOOL_NAMES, type Stats } from "@repo/contract";
import { sql } from "@repo/db";
import type { Executor } from "../events";
import { countNamesSeen } from "../vault";

/**
 * The stat card: one query for the three counts, plus the vault's real names_seen scan. `models`
 * counts only models that made a successful agent tool call, so after a fallback the model that
 * failed before acting is not counted (4 -> 3).
 */
export async function getStats(
  db: Executor,
  request_id: number,
): Promise<Stats> {
  const counts = await db
    .selectFrom("events")
    .select([
      sql<number>`count(DISTINCT org_id)::int`.as("organisations"),
      sql<number>`(count(DISTINCT model) FILTER (
        WHERE actor_kind = 'agent' AND ok
      ))::int`.as("models"),
      sql<number>`(count(*) FILTER (
        WHERE actor_kind = 'agent' AND ok AND action IN (${sql.join(TOOL_NAMES)})
      ))::int`.as("actions"),
    ])
    .where("request_id", "=", request_id)
    .executeTakeFirstOrThrow();
  return {
    request_id,
    organisations: counts.organisations,
    models: counts.models,
    actions: counts.actions,
    names_seen: await countNamesSeen(db, request_id),
  };
}
