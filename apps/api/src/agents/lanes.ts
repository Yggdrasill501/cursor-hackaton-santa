import {
  LANES,
  TRAFFIC_MODEL,
  type LaneBriefs,
  type ModelKey,
  type OrgId,
  type TaskLane,
  type ToolName,
} from "@repo/contract";
import { db, ORGANISATIONS, type DB, type Selectable } from "@repo/db";
import { writeEvent } from "../events";
import type { RunContext } from "../tools";
import type { Limits } from "./limits";
import {
  runAgent,
  systemEventBase,
  type AfterTurn,
  type RunOutcome,
} from "./loop";
import type { ChatClient } from "./models";
import {
  cardUser,
  financeUser,
  logisticsUser,
  rovaniemiUser,
  stockUser,
  systemPrompt,
  transferAccepted,
  type AgentKey,
} from "./prompts";

export interface LaneDeps {
  client: ChatClient;
  limits: Limits;
  missingKey: (model: ModelKey) => string | null;
}

/** Each agent's own tool list. The tool layer rejects anything else. */
export const AGENT_TOOLS: Record<AgentKey, ToolName[]> = {
  hq: ["get_request", "set_verdict", "create_order"],
  prague: ["check_stock", "propose_transfer", "reserve_item"],
  rovaniemi: ["accept_transfer"],
  card: ["write_card"],
  logistics: ["plan_route"],
  finance: ["book_cost", "record_check"],
};

/** The tools whose success completes a run. HQ: set_verdict, then create_order if nice. */
export const REQUIRED_TOOLS: Record<AgentKey, ToolName[]> = {
  hq: ["set_verdict", "create_order"],
  prague: ["reserve_item"],
  rovaniemi: ["accept_transfer"],
  card: ["write_card"],
  logistics: ["plan_route"],
  finance: ["book_cost", "record_check"],
};

export function isDoneFor(key: AgentKey) {
  if (key === "hq") {
    return (s: ReadonlyMap<ToolName, unknown>) =>
      s.has("create_order") ||
      (s.get("set_verdict") as { verdict?: string } | undefined)?.verdict ===
        "naughty";
  }
  const required = REQUIRED_TOOLS[key];
  return (s: ReadonlyMap<ToolName, unknown>) => required.every((t) => s.has(t));
}

const ORG_NAMES = new Map(ORGANISATIONS.map((o) => [o.id, o.name]));
export const orgName = (org: OrgId): string => ORG_NAMES.get(org) ?? org;
export const agentName = (org: OrgId): string => `${orgName(org)} agent`;

const LANE_AGENT: Record<TaskLane, AgentKey> = {
  stock: "prague",
  card: "card",
  logistics: "logistics",
  finance: "finance",
};

type TaskRow = Selectable<DB["tasks"]>;
type RequestRow = Selectable<DB["requests"]>;

function agentRun(
  key: AgentKey,
  ctx: RunContext,
  user: string,
  deps: LaneDeps,
  timeoutMs: number,
  afterTurn?: AfterTurn,
): Promise<RunOutcome> {
  return runAgent({
    ctx,
    client: deps.client,
    system: systemPrompt(key, ctx.agent, orgName(ctx.org_id)),
    user,
    tools: AGENT_TOOLS[key],
    isDone: isDoneFor(key),
    required: REQUIRED_TOOLS[key].join(" and "),
    timeoutMs,
    maxTurns: deps.limits.maxTurns,
    afterTurn,
  });
}

/**
 * Stock lane: Workshop Prague runs; when it proposes a transfer, its clock pauses and the
 * Workshop Rovaniemi agent runs as its own organisation to accept it. Then Prague resumes in the
 * same conversation and reserves.
 */
function stockAttempt(
  ctx: RunContext,
  brief: LaneBriefs["stock"],
  deps: LaneDeps,
  timeoutMs: number,
): Promise<RunOutcome> {
  const afterTurn: AfterTurn = async ({ results }) => {
    const proposed = results.find(
      (r) => r.name === "propose_transfer" && r.result.ok,
    );
    if (!proposed || !proposed.result.ok) return;
    const { transfer_id } = proposed.result.data as { transfer_id: number };
    const transfer = await db
      .selectFrom("transfers")
      .select(["id", "from_org", "to_org", "item_id", "qty"])
      .where("id", "=", transfer_id)
      .executeTakeFirstOrThrow();
    const partner = transfer.from_org as OrgId;
    const partnerCtx: RunContext = {
      ...ctx,
      org_id: partner,
      agent: agentName(partner),
    };
    const outcome = await agentRun(
      "rovaniemi",
      partnerCtx,
      rovaniemiUser({
        transfer_id: transfer.id,
        item_name: brief.item_name,
        item_id: transfer.item_id,
        qty: transfer.qty,
        to_org: transfer.to_org,
      }),
      deps,
      deps.limits.laneTimeoutMs,
    );
    if (!outcome.ok) return { fail: `${partnerCtx.agent}: ${outcome.reason}` };
    return {
      appendUser: transferAccepted({
        transfer_id: transfer.id,
        item_name: brief.item_name,
      }),
    };
  };
  return agentRun("prague", ctx, stockUser(brief), deps, timeoutMs, afterTurn);
}

function attempt(
  task: TaskRow,
  ctx: RunContext,
  deps: LaneDeps,
  timeoutMs: number,
): Promise<RunOutcome> {
  const lane = task.lane as TaskLane;
  switch (lane) {
    case "stock":
      return stockAttempt(
        ctx,
        task.input as unknown as LaneBriefs["stock"],
        deps,
        timeoutMs,
      );
    case "card":
      return agentRun(
        "card",
        ctx,
        cardUser(task.input as unknown as LaneBriefs["card"]),
        deps,
        timeoutMs,
      );
    case "logistics":
      return agentRun(
        "logistics",
        ctx,
        logisticsUser(task.input as unknown as LaneBriefs["logistics"]),
        deps,
        timeoutMs,
      );
    case "finance":
      return agentRun(
        "finance",
        ctx,
        financeUser(task.input as unknown as LaneBriefs["finance"]),
        deps,
        timeoutMs,
      );
  }
}

/**
 * Runs one lane to done or failed. A failed attempt switches to the lane's fallback model once
 * (card -> sol, logistics -> luna), visibly: a model_fallback event, and model / fallback_from on
 * the task and every later event. Traffic letters run everything on luna with no fallback.
 */
export async function runLane(
  task: TaskRow,
  request: RequestRow,
  deps: LaneDeps,
): Promise<void> {
  const lane = task.lane as TaskLane;
  const org = LANES[lane].org;
  const traffic = request.source === "traffic";
  let model: ModelKey = traffic ? TRAFFIC_MODEL : LANES[lane].model;
  let fallback: ModelKey | null = traffic ? null : LANES[lane].fallback;
  let fallbackFrom: ModelKey | null = null;
  const ctxFor = (): RunContext => ({
    request_id: request.id,
    task_id: task.id,
    org_id: org,
    lane,
    agent: agentName(org),
    model,
    fallback_from: fallbackFrom,
  });

  const switchToFallback = async (reason: string) => {
    if (!fallback) return;
    fallbackFrom = model;
    model = fallback;
    fallback = null;
    await writeEvent({
      ...systemEventBase(ctxFor()),
      action: "model_fallback",
      result: { reason },
    });
    await db
      .updateTable("tasks")
      .set({ model, fallback_from: fallbackFrom })
      .where("id", "=", task.id)
      .execute();
  };

  try {
    await db
      .updateTable("tasks")
      .set({ status: "running", started_at: new Date() })
      .where("id", "=", task.id)
      .execute();

    const missing = deps.missingKey(model);
    if (missing && fallback && !deps.missingKey(fallback))
      await switchToFallback(missing);

    let outcome: RunOutcome;
    for (;;) {
      const fast = fallback !== null && (model === "grok" || model === "llama");
      const timeoutMs = fast
        ? deps.limits.fastFallbackTimeoutMs
        : deps.limits.laneTimeoutMs;
      const missingNow = deps.missingKey(model);
      outcome = missingNow
        ? { ok: false, reason: missingNow }
        : await attempt(task, ctxFor(), deps, timeoutMs);
      if (outcome.ok || !fallback) break;
      await switchToFallback(outcome.reason);
    }

    if (outcome.ok) {
      await db
        .updateTable("tasks")
        .set({ status: "done", finished_at: new Date() })
        .where("id", "=", task.id)
        .execute();
      await writeEvent({ ...systemEventBase(ctxFor()), action: "lane_done" });
    } else {
      await failLane(task.id, ctxFor(), outcome.reason);
    }
  } catch (err) {
    const kind = err instanceof Error ? err.name : typeof err;
    console.error(`[runner] ${lane} lane crashed: ${kind}`);
    await failLane(task.id, ctxFor(), "internal error").catch(() => {});
  }
}

async function failLane(
  taskId: number,
  ctx: RunContext,
  reason: string,
): Promise<void> {
  await db
    .updateTable("tasks")
    .set({ status: "failed", error: reason, finished_at: new Date() })
    .where("id", "=", taskId)
    .execute();
  await writeEvent({
    ...systemEventBase(ctx),
    action: "lane_failed",
    ok: false,
    result: { reason },
  });
}
