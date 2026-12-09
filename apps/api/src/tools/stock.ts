import { LANES, normalizeValue, type OrgId } from "@repo/contract";
import { jsonb, sql, type DB, type Transaction } from "@repo/db";
import {
  ToolError,
  type Handler,
  type HandlerArgs,
  type SideEvent,
} from "./types";

type Trx = Transaction<DB>;

function partnersOf(ctx: HandlerArgs<"check_stock">["ctx"]): OrgId[] {
  return LANES[ctx.lane].partners ?? [];
}

async function availableAt(
  trx: Trx,
  org: string,
  item: string,
): Promise<number> {
  const row = await trx
    .selectFrom("stock")
    .select(["qty", "reserved"])
    .where("org_id", "=", org)
    .where("item_id", "=", item)
    .executeTakeFirst();
  return row ? row.qty - row.reserved : 0;
}

async function orgName(trx: Trx, org: string): Promise<string> {
  const row = await trx
    .selectFrom("organisations")
    .select("name")
    .where("id", "=", org)
    .executeTakeFirst();
  return row?.name ?? org;
}

/** "Robotic toy army" -> "robotic toy armies", "Red bike" -> "red bikes". */
export function pluralName(name: string): string {
  const lower = name.toLowerCase();
  if (/[^aeiou]y$/.test(lower)) return `${lower.slice(0, -1)}ies`;
  if (/(s|x|ch|sh)$/.test(lower)) return `${lower}es`;
  return `${lower}s`;
}

/** Every word of the query appears in the item's ID or name ("robot army" finds robot-army). */
function matches(query: string, id: string, name: string): boolean {
  const haystack = normalizeValue(`${id.replace(/-/g, " ")} ${name}`);
  const words = normalizeValue(query.replace(/-/g, " "))
    .split(" ")
    .filter(Boolean);
  return words.length > 0 && words.every((w) => haystack.includes(w));
}

export const checkStock: Handler<"check_stock"> = async ({
  ctx,
  trx,
  request,
  input,
}) => {
  const allowed = [ctx.org_id, ...partnersOf(ctx)];
  if (!allowed.includes(input.org_id)) {
    throw new ToolError(
      `you can check stock only at ${allowed.join(" or ")}, not ${input.org_id}`,
    );
  }
  const rows = await trx
    .selectFrom("stock")
    .innerJoin("items", "items.id", "stock.item_id")
    .select(["items.id", "items.name", "stock.qty", "stock.reserved"])
    .where("stock.org_id", "=", input.org_id)
    .orderBy("items.id")
    .execute();
  const all = rows.map((r) => ({
    item_id: r.id,
    name: r.name,
    available: r.qty - r.reserved,
  }));
  const found = all.filter((i) => matches(input.item_query, i.item_id, i.name));
  const items = found.length > 0 ? found : all;

  const after: SideEvent[] = [];
  if (input.org_id === ctx.org_id && request.item_id) {
    const available = await availableAt(trx, ctx.org_id, request.item_id);
    if (available === 0) {
      const item = await trx
        .selectFrom("items")
        .select("name")
        .where("id", "=", request.item_id)
        .executeTakeFirstOrThrow();
      const message = `${await orgName(trx, ctx.org_id)} is out of ${pluralName(item.name)}`;
      const alert = await trx
        .insertInto("alerts")
        .values({
          request_id: request.id,
          org_id: ctx.org_id,
          item_id: request.item_id,
          kind: "out_of_stock",
          message,
        })
        .onConflict((oc) =>
          oc
            .columns(["org_id", "item_id", "kind"])
            .where("resolved_at", "is", null)
            .doNothing(),
        )
        .returning("id")
        .executeTakeFirst();
      if (alert) {
        after.push({
          action: "alert_opened",
          args: {
            org_id: ctx.org_id,
            item_id: request.item_id,
            kind: "out_of_stock",
          },
          result: { alert_id: alert.id, message },
        });
      }
    }
  }
  return { data: { org_id: input.org_id, items }, after };
};

export const proposeTransfer: Handler<"propose_transfer"> = async ({
  ctx,
  trx,
  request,
  input,
}) => {
  if (input.to_org !== ctx.org_id) {
    throw new ToolError(`to_org must be your own organisation, ${ctx.org_id}`);
  }
  const partners = partnersOf(ctx);
  if (!partners.includes(input.from_org)) {
    throw new ToolError(
      `from_org must be a partner workshop: ${partners.join(", ")}`,
    );
  }
  if (input.item_id !== request.item_id) {
    throw new ToolError(`this request is for item_id "${request.item_id}"`);
  }
  if (input.qty !== 1)
    throw new ToolError("qty must be 1: one item per request");
  const existing = await trx
    .selectFrom("transfers")
    .select(["id", "status"])
    .where("request_id", "=", request.id)
    .where("status", "in", ["proposed", "done"])
    .executeTakeFirst();
  if (existing) {
    throw new ToolError(
      `transfer ${existing.id} for this request is already ${existing.status}`,
    );
  }
  const available = await availableAt(trx, input.from_org, input.item_id);
  if (available < input.qty) {
    throw new ToolError(`${input.from_org} has only ${available} available`);
  }
  const transfer = await trx
    .insertInto("transfers")
    .values({
      request_id: request.id,
      from_org: input.from_org,
      to_org: input.to_org,
      item_id: input.item_id,
      qty: input.qty,
      status: "proposed",
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  return { data: { transfer_id: transfer.id, status: "proposed" } };
};

export const acceptTransfer: Handler<"accept_transfer"> = async ({
  ctx,
  trx,
  request,
  input,
}) => {
  const transfer = await trx
    .selectFrom("transfers")
    .selectAll()
    .where("id", "=", input.transfer_id)
    .forUpdate()
    .executeTakeFirst();
  if (!transfer || transfer.request_id !== request.id) {
    throw new ToolError(`no transfer ${input.transfer_id} for this request`);
  }
  if (transfer.status !== "proposed") {
    throw new ToolError(
      `transfer ${transfer.id} is already ${transfer.status}`,
    );
  }
  if (transfer.from_org !== ctx.org_id) {
    throw new ToolError(
      `only ${transfer.from_org} can accept transfer ${transfer.id}`,
    );
  }
  const taken = await trx
    .updateTable("stock")
    .set((eb) => ({
      qty: eb("qty", "-", transfer.qty),
      updated_at: new Date(),
    }))
    .where("org_id", "=", transfer.from_org)
    .where("item_id", "=", transfer.item_id)
    .where(sql<boolean>`qty - reserved >= ${transfer.qty}`)
    .executeTakeFirst();
  if (Number(taken.numUpdatedRows) !== 1) {
    throw new ToolError(
      `${ctx.org_id} does not have ${transfer.qty} available`,
    );
  }
  await trx
    .insertInto("stock")
    .values({
      org_id: transfer.to_org,
      item_id: transfer.item_id,
      qty: transfer.qty,
    })
    .onConflict((oc) =>
      oc.columns(["org_id", "item_id"]).doUpdateSet((eb) => ({
        qty: eb("stock.qty", "+", eb.ref("excluded.qty")),
        updated_at: new Date(),
      })),
    )
    .execute();
  await trx
    .updateTable("transfers")
    .set({ status: "done", updated_at: new Date() })
    .where("id", "=", transfer.id)
    .execute();
  return { data: { transfer_id: transfer.id, status: "done" } };
};

export const reserveItem: Handler<"reserve_item"> = async ({
  ctx,
  trx,
  request,
  input,
}) => {
  if (input.item_id !== request.item_id) {
    throw new ToolError(`this request is for item_id "${request.item_id}"`);
  }
  if (ctx.task_id === null)
    throw new ToolError("reserve_item needs a stock task");
  const task = await trx
    .selectFrom("tasks")
    .select(["output"])
    .where("id", "=", ctx.task_id)
    .forUpdate()
    .executeTakeFirstOrThrow();
  if (
    task.output &&
    typeof task.output === "object" &&
    "reserved_at" in task.output
  ) {
    throw new ToolError("the item for this request is already reserved");
  }

  const reserved = await trx
    .updateTable("stock")
    .set((eb) => ({ reserved: eb("reserved", "+", 1), updated_at: new Date() }))
    .where("org_id", "=", ctx.org_id)
    .where("item_id", "=", input.item_id)
    .where(sql<boolean>`qty - reserved >= 1`)
    .returning(["qty", "reserved"])
    .executeTakeFirst();
  if (!reserved) {
    throw new ToolError(
      `no ${input.item_id} available at ${ctx.org_id}; get one from a partner workshop first`,
    );
  }

  const after: SideEvent[] = [];
  const resolved = await trx
    .updateTable("alerts")
    .set({ resolved_at: new Date() })
    .where("org_id", "=", ctx.org_id)
    .where("item_id", "=", input.item_id)
    .where("kind", "=", "out_of_stock")
    .where("resolved_at", "is", null)
    .returning(["id", "message"])
    .execute();
  for (const a of resolved) {
    after.push({
      action: "alert_resolved",
      args: {
        org_id: ctx.org_id,
        item_id: input.item_id,
        kind: "out_of_stock",
      },
      result: { alert_id: a.id, message: a.message },
    });
  }

  const transfer = await trx
    .selectFrom("transfers")
    .select("id")
    .where("request_id", "=", request.id)
    .where("to_org", "=", ctx.org_id)
    .where("status", "=", "done")
    .executeTakeFirst();
  await trx
    .updateTable("tasks")
    .set({
      output: jsonb({
        reserved_at: ctx.org_id,
        transfer_id: transfer?.id ?? null,
      }),
    })
    .where("id", "=", ctx.task_id)
    .execute();

  return {
    data: {
      org_id: ctx.org_id,
      item_id: input.item_id,
      available_after: reserved.qty - reserved.reserved,
    },
    after,
  };
};
