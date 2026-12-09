import { LANES, TRAFFIC_MODEL } from "@repo/contract";
import { db } from "@repo/db";
import { waitUntil } from "@vercel/functions";
import { writeEvent } from "../events";
import { deliver as deliverDefault } from "../executor/deliver";
import type { DeliverResult } from "../executor/types";
import type { RunContext } from "../tools";
import { LIMITS } from "./limits";
import {
  AGENT_TOOLS,
  agentName,
  isDoneFor,
  orgName,
  runLane,
  type LaneDeps,
} from "./lanes";
import { runAgent, systemEventBase, type RunOutcome } from "./loop";
import { missingKey, openAiChat } from "./models";
import { hqUser, systemPrompt } from "./prompts";

export interface RuntimeDeps extends LaneDeps {
  deliver: (requestId: number) => Promise<DeliverResult>;
}

export function defaultDeps(): RuntimeDeps {
  return {
    client: openAiChat,
    limits: LIMITS,
    missingKey,
    deliver: deliverDefault,
  };
}

/** The error's kind only: a message can quote the values it was given. */
const errName = (err: unknown): string =>
  err instanceof Error ? err.name : typeof err;

/**
 * Called by POST /intake after its transaction commits. Returns at once; never throws.
 * On Vercel, waitUntil holds the invocation open until the lanes finish. Without it
 * the runtime freezes when the response is sent. Locally it is a no-op.
 */
export function startRequest(
  requestId: number,
  deps: RuntimeDeps = defaultDeps(),
): void {
  const job = runRequest(requestId, deps).catch((err: unknown) => {
    console.error(`[runner] request ${requestId} crashed: ${errName(err)}`);
  });
  waitUntil(job);
}

async function setFailed(requestId: number, from: string[]): Promise<void> {
  await db
    .updateTable("requests")
    .set({ status: "failed", updated_at: new Date() })
    .where("id", "=", requestId)
    .where("status", "in", from)
    .execute();
}

/** Fails the request's queued and running tasks, one lane_failed event each. */
async function failOpenTasks(requestId: number, reason: string): Promise<void> {
  const tasks = await db
    .updateTable("tasks")
    .set({ status: "failed", error: reason, finished_at: new Date() })
    .where("request_id", "=", requestId)
    .where("status", "in", ["queued", "running"])
    .returning(["id", "lane", "org_id", "model", "fallback_from"])
    .execute();
  for (const t of tasks) {
    await writeEvent({
      request_id: requestId,
      task_id: t.id,
      org_id: t.org_id as RunContext["org_id"],
      lane: t.lane as RunContext["lane"],
      actor_kind: "system",
      agent: agentName(t.org_id as RunContext["org_id"]),
      model: t.model as RunContext["model"],
      fallback_from: t.fallback_from as RunContext["fallback_from"],
      action: "lane_failed",
      saw_text: null,
      args: {},
      result: { reason },
      ok: false,
      duration_ms: null,
    });
  }
}

/**
 * HQ, then the four lanes in parallel, then the executor's deliver once all four are terminal.
 * A thrown error never escapes as a stuck run: in HQ it is a normal HQ failure ("internal
 * error"); after HQ it fails every open lane and the request.
 */
export async function runRequest(
  requestId: number,
  deps: RuntimeDeps = defaultDeps(),
): Promise<void> {
  const request = await db
    .selectFrom("requests")
    .selectAll()
    .where("id", "=", requestId)
    .executeTakeFirst();
  if (!request || request.status !== "received") return;

  const model = request.source === "traffic" ? TRAFFIC_MODEL : LANES.hq.model;
  const ctx: RunContext = {
    request_id: request.id,
    task_id: null,
    org_id: LANES.hq.org,
    lane: "hq",
    agent: agentName(LANES.hq.org),
    model,
    fallback_from: null,
  };
  let hq: RunOutcome;
  try {
    const missing = deps.missingKey(model);
    hq = missing
      ? { ok: false, reason: missing }
      : await runAgent({
          ctx,
          client: deps.client,
          system: systemPrompt("hq", ctx.agent, orgName(ctx.org_id)),
          user: hqUser(request.id),
          tools: AGENT_TOOLS.hq,
          isDone: isDoneFor("hq"),
          required: "set_verdict and create_order",
          timeoutMs: deps.limits.hqTimeoutMs,
          maxTurns: deps.limits.maxTurns,
        });
  } catch (err) {
    console.error(
      `[runner] HQ crashed for request ${request.id}: ${errName(err)}`,
    );
    hq = { ok: false, reason: "internal error" };
  }
  if (!hq.ok) {
    await writeEvent({
      ...systemEventBase(ctx),
      action: "lane_failed",
      ok: false,
      result: { reason: hq.reason },
    });
    await setFailed(request.id, ["received", "judged"]);
    return;
  }

  try {
    await writeEvent({ ...systemEventBase(ctx), action: "lane_done" });

    const ordered = await db
      .selectFrom("requests")
      .selectAll()
      .where("id", "=", request.id)
      .executeTakeFirstOrThrow();
    if (ordered.status !== "ordered") return; // naughty: judged is terminal

    const tasks = await db
      .selectFrom("tasks")
      .selectAll()
      .where("request_id", "=", request.id)
      .orderBy("id")
      .execute();
    await Promise.allSettled(tasks.map((task) => runLane(task, ordered, deps)));
    await deliverOnce(request.id, deps);
  } catch (err) {
    console.error(
      `[runner] request ${request.id} failed after HQ: ${errName(err)}`,
    );
    await failOpenTasks(request.id, "internal error").catch(() => {});
    await setFailed(request.id, ["ordered"]).catch(() => {});
  }
}

/** Calls the executor once. A throw writes the executor's failed deliver event, then rethrows. */
async function deliverOnce(
  requestId: number,
  deps: RuntimeDeps,
): Promise<void> {
  let result: DeliverResult;
  try {
    result = await deps.deliver(requestId);
  } catch (err) {
    await writeEvent({
      request_id: requestId,
      task_id: null,
      org_id: null,
      lane: null,
      actor_kind: "executor",
      agent: "Executor",
      model: null,
      fallback_from: null,
      action: "deliver",
      saw_text: null,
      args: { request_id: requestId },
      result: { error: "deliver failed" },
      ok: false,
      duration_ms: null,
    }).catch(() => {});
    throw err;
  }
  if (!result.ok) await setFailed(requestId, ["ordered"]);
}

/**
 * On boot, before listening: nothing survives a restart. In-flight requests and their queued or
 * running lanes end "failed" ("runtime restarted"), so the projector never shows a stuck lane.
 */
export async function recoverInterruptedRuns(): Promise<number> {
  const stuck = await db
    .selectFrom("requests")
    .select(["id", "status"])
    .where((eb) =>
      eb.or([
        eb("status", "in", ["received", "ordered"]),
        eb.and([eb("status", "=", "judged"), eb("verdict", "=", "nice")]),
      ]),
    )
    .execute();
  const reason = "runtime restarted";

  for (const request of stuck) {
    await failOpenTasks(request.id, reason);
    if (request.status !== "ordered") {
      await writeEvent({
        request_id: request.id,
        task_id: null,
        org_id: LANES.hq.org,
        lane: "hq",
        actor_kind: "system",
        agent: agentName(LANES.hq.org),
        model: null,
        fallback_from: null,
        action: "lane_failed",
        saw_text: null,
        args: {},
        result: { reason },
        ok: false,
        duration_ms: null,
      });
    }
    await setFailed(request.id, ["received", "judged", "ordered"]);
  }
  return stuck.length;
}
