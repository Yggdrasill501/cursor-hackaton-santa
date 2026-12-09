import {
  isToolName,
  TOOL_DEFS,
  type EventAction,
  type Token,
  type ToolName,
  type ToolResult,
} from "@repo/contract";
import { db } from "@repo/db";
import { writeEvent, type NewEvent } from "../events";
import { realValueChecker } from "../vault";
import { createOrder, getRequest, setVerdict } from "./hq";
import { bookCost, planRoute, recordCheck, writeCard } from "./lanes";
import {
  acceptTransfer,
  checkStock,
  proposeTransfer,
  reserveItem,
} from "./stock";
import {
  ToolError,
  type Handler,
  type Handlers,
  type RunContext,
  type SideEvent,
} from "./types";
import { validateArgs } from "./validate";

export { ToolError, type RunContext } from "./types";

const HANDLERS: Handlers = {
  get_request: getRequest,
  set_verdict: setVerdict,
  create_order: createOrder,
  check_stock: checkStock,
  propose_transfer: proposeTransfer,
  accept_transfer: acceptTransfer,
  reserve_item: reserveItem,
  write_card: writeCard,
  plan_route: planRoute,
  book_cost: bookCost,
  record_check: recordCheck,
};

export const REJECTED = "[rejected]";

/** The event action for a name that is not a tool: the attempted name goes to args only. */
export const UNKNOWN_TOOL = "unknown_tool" satisfies EventAction;

/**
 * Replaces every string and object key that contains a vault real value with "[rejected]", so a
 * leak never lands in events.args, the log it is rejected from. Returns the first hit's path
 * (built from the replaced keys) and token.
 */
function redact(
  value: unknown,
  check: (text: string) => Token | null,
  path: string,
  hit: { path: string; token: Token } | null = null,
): { value: unknown; hit: { path: string; token: Token } | null } {
  if (typeof value === "string") {
    const token = check(value);
    return token
      ? { value: REJECTED, hit: hit ?? { path, token } }
      : { value, hit };
  }
  if (Array.isArray(value)) {
    const out: unknown[] = [];
    for (const [i, v] of value.entries()) {
      const r = redact(v, check, `${path}[${i}]`, hit);
      out.push(r.value);
      hit = r.hit;
    }
    return { value: out, hit };
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [rawKey, v] of Object.entries(value)) {
      const keyToken = check(rawKey);
      const k = keyToken ? REJECTED : rawKey;
      const keyPath = path ? `${path}.${k}` : k;
      if (keyToken) hit ??= { path: keyPath, token: keyToken };
      const r = redact(v, check, keyPath, hit);
      out[k] = r.value;
      hit = r.hit;
    }
    return { value: out, hit };
  }
  return { value, hit };
}

function parseJson(raw: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: raw.trim() === "" ? {} : JSON.parse(raw) };
  } catch {
    return { ok: false };
  }
}

/**
 * The only way an agent touches the world. Checks the tool, the arguments, the context's
 * request and every string for real values, runs the handler in one transaction, and writes
 * exactly one event for the call, success or failure.
 */
export async function callTool(
  ctx: RunContext,
  allowed: readonly ToolName[],
  name: string,
  rawArgs: string,
): Promise<ToolResult<unknown>> {
  const started = performance.now();
  const check = await realValueChecker(db);

  const parsed = parseJson(rawArgs);
  const redacted = redact(
    parsed.ok ? parsed.value : { raw: rawArgs },
    check,
    "",
  );
  const known = isToolName(name);
  const eventArgs: Record<string, unknown> =
    redacted.value &&
    typeof redacted.value === "object" &&
    !Array.isArray(redacted.value)
      ? (redacted.value as Record<string, unknown>)
      : { raw: redacted.value };
  if (!known) {
    eventArgs.attempted_tool = check(name) ? REJECTED : name.slice(0, 64);
  }
  const action: EventAction = known ? name : UNKNOWN_TOOL;
  const keyLabel = (key: string) => (check(key) ? REJECTED : key);

  let result: ToolResult<unknown>;
  let after: SideEvent[] = [];
  try {
    if (!known) {
      throw new ToolError(
        `unknown tool; tools available to ${ctx.agent}: ${allowed.join(", ")}`,
      );
    }
    if (!allowed.includes(name)) {
      throw new ToolError(`tool ${name} not available to ${ctx.agent}`);
    }
    if (!parsed.ok) throw new ToolError("arguments are not valid JSON");
    const valid = validateArgs(
      TOOL_DEFS[name].input_schema,
      parsed.value,
      keyLabel,
    );
    if (!valid.ok) throw new ToolError(valid.error);
    const input = valid.value;
    if ("request_id" in input && input.request_id !== ctx.request_id) {
      throw new ToolError(
        `request_id must be ${ctx.request_id}, the request in your brief`,
      );
    }
    if (redacted.hit) {
      throw new ToolError(
        `${redacted.hit.path || "arguments"} contains a real value (${redacted.hit.token}); refer to people and places only by their tokens`,
      );
    }

    const handler = HANDLERS[name] as Handler<ToolName>;
    const out = await db.transaction().execute(async (trx) => {
      const request = await trx
        .selectFrom("requests")
        .selectAll()
        .where("id", "=", ctx.request_id)
        .forUpdate()
        .executeTakeFirst();
      if (!request) throw new ToolError(`no request ${ctx.request_id}`);
      return handler({ ctx, trx, request, input: input as never });
    });
    result = { ok: true, data: out.data };
    after = out.after ?? [];
  } catch (err) {
    if (err instanceof ToolError) {
      result = { ok: false, error: err.message };
    } else {
      // A database error can quote the values it was given: log the kind only.
      const code = (err as { code?: string }).code;
      console.error(
        `[tools] ${name} failed: ${(err as Error).name}${code ? ` ${code}` : ""}`,
      );
      result = { ok: false, error: "tool failed: internal error" };
    }
  }

  const base: Omit<
    NewEvent,
    "action" | "args" | "result" | "ok" | "duration_ms"
  > = {
    request_id: ctx.request_id,
    task_id: ctx.task_id,
    org_id: ctx.org_id,
    lane: ctx.lane,
    actor_kind: "agent",
    agent: ctx.agent,
    model: ctx.model,
    fallback_from: ctx.fallback_from,
    saw_text: null,
  };
  await writeEvent({
    ...base,
    action,
    args: eventArgs,
    result: result.ok ? toRecord(result.data) : { error: result.error },
    ok: result.ok,
    duration_ms: Math.round(performance.now() - started),
  });
  for (const e of after) {
    await writeEvent({
      ...base,
      actor_kind: "system",
      action: e.action,
      args: e.args,
      result: e.result,
      ok: true,
      duration_ms: null,
    });
  }
  return result;
}

function toRecord(data: unknown): Record<string, unknown> {
  return data && typeof data === "object" && !Array.isArray(data)
    ? (data as Record<string, unknown>)
    : { value: data };
}
