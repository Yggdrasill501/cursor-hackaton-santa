import {
  findTokens,
  type ItemId,
  type OrgId,
  type Token,
} from "@repo/contract";
import { db } from "@repo/db";
import { writeEvent, type NewEvent } from "../events";
import { assertNoRealValues, findRealValue } from "../vault";
import type { DeliverEventResult, DeliverResult, MissingPart } from "./types";

// Plain code, no model: nothing in this module may import a model client.

class NotOrdered extends Error {}

const LANE_PART: Record<string, MissingPart> = {
  stock: "stock",
  card: "card",
  logistics: "route",
  finance: "finance",
};

function eventRow(
  requestId: number,
  ok: boolean,
  result: Record<string, unknown>,
  durationMs: number,
): NewEvent {
  return {
    request_id: requestId,
    task_id: null,
    // The executor is Santa's infrastructure, not a seventh organisation.
    org_id: null,
    lane: null,
    actor_kind: "executor",
    agent: "Executor",
    model: null,
    fallback_from: null,
    action: "deliver",
    saw_text: null,
    args: { request_id: requestId },
    result,
    ok,
    duration_ms: durationMs,
  };
}

/**
 * The last mile, in one transaction: the reserved gift leaves the workshop, the request becomes
 * delivered, and one tokens-only "deliver" event is written. Failed lanes are left out and named
 * in `missing`. A second call is a no-op.
 */
export async function deliver(requestId: number): Promise<DeliverResult> {
  const started = performance.now();
  try {
    return await db
      .transaction()
      .execute(async (trx): Promise<DeliverResult> => {
        const request = await trx
          .selectFrom("requests")
          .selectAll()
          .where("id", "=", requestId)
          .forUpdate()
          .executeTakeFirst();
        if (!request) throw new NotOrdered("request not found");
        if (request.status === "delivered") {
          return { ok: true, request_id: requestId, already_delivered: true };
        }
        if (request.status !== "ordered" || !request.item_id) {
          throw new NotOrdered("request is not ordered");
        }

        const tasks = await trx
          .selectFrom("tasks")
          .select(["lane", "status", "output"])
          .where("request_id", "=", requestId)
          .execute();
        const byLane = new Map(tasks.map((t) => [t.lane, t]));
        const missing: MissingPart[] = [];

        let stock: DeliverEventResult["stock"] = null;
        const stockTask = byLane.get("stock");
        const reservedAt =
          stockTask?.status === "done"
            ? ((stockTask.output as { reserved_at?: OrgId } | null)
                ?.reserved_at ?? null)
            : null;
        if (reservedAt) {
          const moved = await trx
            .updateTable("stock")
            .set((eb) => ({
              qty: eb("qty", "-", 1),
              reserved: eb("reserved", "-", 1),
              updated_at: new Date(),
            }))
            .where("org_id", "=", reservedAt)
            .where("item_id", "=", request.item_id)
            .where("reserved", ">=", 1)
            .returning("qty")
            .executeTakeFirst();
          if (moved) stock = { org_id: reservedAt, qty_after: moved.qty };
        }
        if (!stock) missing.push("stock");

        const cardTask = byLane.get("card");
        const card =
          cardTask?.status === "done"
            ? ((cardTask.output as { text_with_tokens?: string } | null)
                ?.text_with_tokens ?? null)
            : null;
        if (!card) missing.push("card");

        for (const lane of ["logistics", "finance"] as const) {
          if (byLane.get(lane)?.status !== "done")
            missing.push(LANE_PART[lane]!);
        }

        await trx
          .updateTable("requests")
          .set({ status: "delivered", updated_at: new Date() })
          .where("id", "=", requestId)
          .execute();

        const result: DeliverEventResult = {
          subject_token: request.subject_token as Token,
          item_id: request.item_id as ItemId,
          stock,
          card_tokens: card ? findTokens(card) : [],
          place_tokens: [request.address_token, request.city_token].filter(
            (t): t is Token => t !== null,
          ),
          zone: request.zone,
          missing,
        };
        await assertNoRealValues(trx, JSON.stringify(result));
        await writeEvent(
          eventRow(
            requestId,
            true,
            { ...result },
            Math.round(performance.now() - started),
          ),
          trx,
        );
        return {
          ok: true,
          request_id: requestId,
          already_delivered: false,
          ...result,
        };
      });
  } catch (err) {
    if (err instanceof NotOrdered) {
      // Nothing is written for a request that isn't ordered.
      return { ok: false, request_id: requestId, error: err.message };
    }
    let message = err instanceof Error ? err.message : "deliver failed";
    if (await findRealValue(db, message).catch(() => "unknown"))
      message = "deliver failed";
    await writeEvent(
      eventRow(
        requestId,
        false,
        { error: message },
        Math.round(performance.now() - started),
      ),
    ).catch(() => {});
    return { ok: false, request_id: requestId, error: message };
  }
}
