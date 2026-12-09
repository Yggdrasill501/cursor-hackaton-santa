import {
  DELIVERY_WINDOW,
  LANES,
  TASK_LANES,
  TRAFFIC_MODEL,
  type ItemAttrs,
  type LaneBriefs,
  type RequestAttrs,
  type TaskLane,
  type Token,
} from "@repo/contract";
import { jsonb } from "@repo/db";
import { ToolError, type Handler } from "./types";

export const getRequest: Handler<"get_request"> = async ({ trx, request }) => {
  if (request.status !== "received") {
    throw new ToolError(
      `request ${request.id} is ${request.status}, not received`,
    );
  }
  const items = await trx
    .selectFrom("items")
    .select(["id", "name", "attrs"])
    .orderBy("unit_cost_eur", "desc")
    .execute();
  return {
    data: {
      request_id: request.id,
      subject_token: request.subject_token as Token,
      text_with_tokens: request.text_with_tokens,
      attrs: request.attrs as RequestAttrs,
      zone: request.zone,
      catalog: items.map((i) => ({
        item_id: i.id,
        name: i.name,
        attrs: i.attrs as ItemAttrs,
      })),
    },
  };
};

export const setVerdict: Handler<"set_verdict"> = async ({
  trx,
  request,
  input,
}) => {
  if (request.status !== "received") {
    throw new ToolError(`request ${request.id} is already ${request.status}`);
  }
  await trx
    .updateTable("requests")
    .set({
      verdict: input.verdict,
      verdict_reason: input.reason,
      status: "judged",
      updated_at: new Date(),
    })
    .where("id", "=", request.id)
    .execute();
  return { data: { request_id: request.id, verdict: input.verdict } };
};

export const createOrder: Handler<"create_order"> = async ({
  trx,
  request,
  input,
}) => {
  if (request.status !== "judged" || request.verdict !== "nice") {
    throw new ToolError(
      request.status === "received"
        ? "judge the request with set_verdict first"
        : `request ${request.id} is ${request.status}${request.verdict ? ` (${request.verdict})` : ""}; only a nice, judged request can be ordered`,
    );
  }
  const item = await trx
    .selectFrom("items")
    .select(["id", "name", "unit_cost_eur"])
    .where("id", "=", input.item_id)
    .executeTakeFirst();
  if (!item) {
    throw new ToolError(
      `unknown item_id "${input.item_id}"; pick one from the catalogue`,
    );
  }

  await trx
    .updateTable("requests")
    .set({ item_id: item.id, status: "ordered", updated_at: new Date() })
    .where("id", "=", request.id)
    .execute();

  const briefs: LaneBriefs = {
    stock: {
      request_id: request.id,
      item_id: item.id,
      item_name: item.name,
      home_org: LANES.stock.org,
      partner_orgs: LANES.stock.partners ?? [],
    },
    card: {
      request_id: request.id,
      subject_token: request.subject_token as Token,
      text_with_tokens: request.text_with_tokens,
      item_name: item.name,
    },
    logistics: {
      request_id: request.id,
      item_name: item.name,
      zone: request.zone,
      window: DELIVERY_WINDOW,
    },
    finance: {
      request_id: request.id,
      item_id: item.id,
      item_name: item.name,
      unit_cost_eur: item.unit_cost_eur,
    },
  };

  const rows = await trx
    .insertInto("tasks")
    .values(
      TASK_LANES.map((lane) => ({
        request_id: request.id,
        lane,
        org_id: LANES[lane].org,
        model: request.source === "traffic" ? TRAFFIC_MODEL : LANES[lane].model,
        status: "queued",
        input: jsonb(briefs[lane]),
      })),
    )
    .returning(["id", "lane"])
    .execute();

  const task_ids = Object.fromEntries(
    rows.map((r) => [r.lane, r.id]),
  ) as Record<TaskLane, number>;
  return { data: { request_id: request.id, item_id: item.id, task_ids } };
};
