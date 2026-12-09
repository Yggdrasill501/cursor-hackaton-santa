import {
  DELIVERY_WINDOW,
  findTokens,
  type OrgId,
  type Token,
} from "@repo/contract";
import { jsonb, type DB, type Transaction } from "@repo/db";
import { knownTokens } from "../vault";
import { routeFor } from "./route-map";
import { ToolError, type Handler, type RunContext } from "./types";

// Card, logistics and finance: each writes its lane's tasks.output.

function taskId(ctx: RunContext): number {
  if (ctx.task_id === null)
    throw new ToolError(`${ctx.lane} tools need a task`);
  return ctx.task_id;
}

async function readOutput(
  trx: Transaction<DB>,
  id: number,
): Promise<Record<string, unknown>> {
  const row = await trx
    .selectFrom("tasks")
    .select("output")
    .where("id", "=", id)
    .forUpdate()
    .executeTakeFirstOrThrow();
  const out = row.output;
  return out && typeof out === "object" && !Array.isArray(out)
    ? { ...out }
    : {};
}

async function writeOutput(
  trx: Transaction<DB>,
  id: number,
  output: unknown,
): Promise<void> {
  await trx
    .updateTable("tasks")
    .set({ output: jsonb(output) })
    .where("id", "=", id)
    .execute();
}

export const writeCard: Handler<"write_card"> = async ({
  ctx,
  trx,
  request,
  input,
}) => {
  const id = taskId(ctx);
  const subject = request.subject_token as Token;
  if (!input.text_with_tokens.includes(subject)) {
    throw new ToolError(`the card must address the child as ${subject}`);
  }
  const tokens = findTokens(input.text_with_tokens);
  const known = await knownTokens(trx, tokens);
  const unknown = tokens.filter((t) => !known.has(t));
  if (unknown.length > 0) {
    throw new ToolError(
      `unknown tokens: ${unknown.join(", ")}; copy tokens exactly as they appear in your brief`,
    );
  }
  // Only the letter's own tokens: a card must not mention people or places from other letters.
  const letter = new Set(findTokens(request.text_with_tokens));
  const extra = tokens.filter((t) => t !== subject && !letter.has(t));
  if (extra.length > 0) {
    throw new ToolError(
      `tokens not in this letter: ${extra.join(", ")}; use only tokens from your brief`,
    );
  }
  await writeOutput(trx, id, { text_with_tokens: input.text_with_tokens });
  return { data: { task_id: id } };
};

export const planRoute: Handler<"plan_route"> = async ({
  ctx,
  trx,
  request,
  input,
}) => {
  const id = taskId(ctx);
  const org = await trx
    .selectFrom("organisations")
    .select("kind")
    .where("id", "=", input.from_org)
    .executeTakeFirst();
  if (org?.kind !== "workshop") {
    throw new ToolError(`from_org must be a workshop, e.g. "workshop-prague"`);
  }
  if (input.zone !== request.zone) {
    throw new ToolError(
      `zone must be "${request.zone}", exactly as in your brief`,
    );
  }
  if (input.window !== DELIVERY_WINDOW) {
    throw new ToolError(
      `window must be "${DELIVERY_WINDOW}", exactly as in your brief`,
    );
  }
  const from_org = input.from_org as OrgId;
  const output = {
    from_org,
    hops: routeFor(from_org, input.zone),
    zone: input.zone,
    window: input.window,
  };
  await writeOutput(trx, id, output);
  return { data: output };
};

export const bookCost: Handler<"book_cost"> = async ({ ctx, trx, input }) => {
  const id = taskId(ctx);
  const out = await readOutput(trx, id);
  await writeOutput(trx, id, {
    ...out,
    cost_eur: input.amount_eur,
    memo: input.memo,
    checks: Array.isArray(out.checks) ? out.checks : [],
  });
  return { data: { cost_eur: input.amount_eur } };
};

export const recordCheck: Handler<"record_check"> = async ({
  ctx,
  trx,
  input,
}) => {
  const id = taskId(ctx);
  const out = await readOutput(trx, id);
  const checks = (Array.isArray(out.checks) ? out.checks : []).filter(
    (c) =>
      !(
        c &&
        typeof c === "object" &&
        (c as { check?: unknown }).check === input.check
      ),
  );
  checks.push({ check: input.check, passed: input.passed });
  await writeOutput(trx, id, { ...out, checks });
  return { data: { check: input.check, passed: input.passed } };
};
