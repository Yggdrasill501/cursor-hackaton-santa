import {
  isToolName,
  TOOL_DEFS,
  type ToolName,
  type ToolResult,
} from "@repo/contract";
import { db } from "@repo/db";
import { writeEvent } from "../events";
import { callTool, type RunContext } from "../tools";
import { findRealValue } from "../vault";
import type { ChatClient, ChatMessage, ChatTurn } from "./models";
import { sawText } from "./prompts";

export type RunOutcome = { ok: true } | { ok: false; reason: string };

export interface TurnResults {
  results: { name: string; result: ToolResult<unknown> }[];
}

/** Runs between turns with the agent's clock paused (the stock lane runs Rovaniemi here). */
export type AfterTurn = (
  turn: TurnResults,
) => Promise<void | { appendUser: string } | { fail: string }>;

export interface RunAgentOptions {
  ctx: RunContext;
  client: ChatClient;
  system: string;
  user: string;
  tools: readonly ToolName[];
  /** True once the required tools have succeeded; gets the last data per successful tool. */
  isDone: (succeeded: ReadonlyMap<ToolName, unknown>) => boolean;
  /** For the failure reason: "ended without write_card". */
  required: string;
  timeoutMs: number;
  maxTurns: number;
  afterTurn?: AfterTurn;
}

export function systemEventBase(ctx: RunContext) {
  return {
    request_id: ctx.request_id,
    task_id: ctx.task_id,
    org_id: ctx.org_id,
    lane: ctx.lane,
    actor_kind: "system" as const,
    agent: ctx.agent,
    model: ctx.model,
    fallback_from: ctx.fallback_from,
    saw_text: null,
    args: {},
    result: {},
    ok: true,
    duration_ms: null,
  };
}

/**
 * The failure reason for a provider error, stored in tasks.error and event results. A provider
 * can echo what it was sent; if the text holds a vault real value (or the check itself fails),
 * only "provider error" is kept.
 */
async function providerError(err: unknown): Promise<string> {
  const e = (err ?? {}) as { status?: number; message?: string };
  const message = (e.message ?? String(err)).replace(/\s+/g, " ").slice(0, 160);
  const reason = `provider error: ${e.status ? `${e.status} ` : ""}${message}`;
  const leak = await findRealValue(db, reason).catch(() => "check failed");
  return leak ? "provider error" : reason;
}

/**
 * One agent loop on one model: messages in, tool calls out, until the required tools have all
 * succeeded (stop at once, no extra model call), the model stops calling tools, the turn limit,
 * the timeout, or a provider error. The final assistant text is never stored.
 */
export async function runAgent(opts: RunAgentOptions): Promise<RunOutcome> {
  const { ctx, client, system, user, tools, isDone, timeoutMs, maxTurns } =
    opts;
  const defs = tools.map((name) => TOOL_DEFS[name]);
  const messages: ChatMessage[] = [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
  await writeEvent({
    ...systemEventBase(ctx),
    action: "lane_started",
    saw_text: sawText(system, user),
  });

  const succeeded = new Map<ToolName, unknown>();
  const timeout = `timeout after ${timeoutMs / 1000} s`;
  let elapsed = 0;

  for (let turn = 0; turn < maxTurns; turn++) {
    const remaining = timeoutMs - elapsed;
    if (remaining <= 0) return { ok: false, reason: timeout };
    const started = performance.now();

    const signal = AbortSignal.timeout(Math.max(1, Math.ceil(remaining)));
    let reply: ChatTurn;
    try {
      reply = await client.complete({
        model: ctx.model,
        messages,
        tools: defs,
        signal,
      });
    } catch (err) {
      return {
        ok: false,
        reason: signal.aborted ? timeout : await providerError(err),
      };
    }
    if (reply.tool_calls.length === 0) {
      return { ok: false, reason: `ended without ${opts.required}` };
    }
    messages.push({
      role: "assistant",
      content: reply.content,
      tool_calls: reply.tool_calls.map((c) => ({
        id: c.id,
        type: "function" as const,
        function: { name: c.name, arguments: c.arguments },
      })),
    });

    const results: TurnResults["results"] = [];
    for (const call of reply.tool_calls) {
      const result = await callTool(ctx, tools, call.name, call.arguments);
      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: JSON.stringify(result),
      });
      results.push({ name: call.name, result });
      if (result.ok && isToolName(call.name))
        succeeded.set(call.name, result.data);
      if (isDone(succeeded)) return { ok: true };
    }
    elapsed += performance.now() - started;
    if (elapsed >= timeoutMs) return { ok: false, reason: timeout };

    const next = await opts.afterTurn?.({ results });
    if (next && "fail" in next) return { ok: false, reason: next.fail };
    if (next && "appendUser" in next) {
      messages.push({ role: "user", content: next.appendUser });
    }
  }
  return { ok: false, reason: `no result after ${maxTurns} turns` };
}
