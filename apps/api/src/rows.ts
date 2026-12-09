import type {
  Alert,
  EventRow,
  Organisation,
  RequestRow,
  StockRow,
  Task,
  Transfer,
} from "@repo/contract";
import type { DB, Selectable } from "@repo/db";

// One mapper per table: database rows -> contract shapes. Tokens only; vault_entries never appears.

type Row<T extends keyof DB> = Selectable<DB[T]>;

const iso = (d: Date | string): string =>
  d instanceof Date ? d.toISOString() : new Date(d).toISOString();
const isoOrNull = (d: Date | string | null): string | null =>
  d === null ? null : iso(d);
const obj = (v: unknown): Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};

export function toRequestRow(r: Row<"requests">): RequestRow {
  return {
    id: r.id,
    source: r.source as RequestRow["source"],
    subject_token: r.subject_token as RequestRow["subject_token"],
    city_token: r.city_token as RequestRow["city_token"],
    address_token: r.address_token as RequestRow["address_token"],
    zone: r.zone,
    text_with_tokens: r.text_with_tokens,
    attrs: obj(r.attrs) as RequestRow["attrs"],
    item_id: r.item_id,
    verdict: r.verdict as RequestRow["verdict"],
    verdict_reason: r.verdict_reason,
    status: r.status as RequestRow["status"],
    created_at: iso(r.created_at),
    updated_at: iso(r.updated_at),
  };
}

export function toTask(r: Row<"tasks">): Task {
  return {
    id: r.id,
    request_id: r.request_id,
    lane: r.lane as Task["lane"],
    org_id: r.org_id as Task["org_id"],
    model: r.model as Task["model"],
    fallback_from: r.fallback_from as Task["fallback_from"],
    status: r.status as Task["status"],
    input: r.input as unknown as Task["input"],
    output: r.output as unknown as Task["output"],
    error: r.error,
    started_at: isoOrNull(r.started_at),
    finished_at: isoOrNull(r.finished_at),
  };
}

export function toEventRow(r: Row<"events">): EventRow {
  return {
    id: r.id,
    ts: iso(r.ts),
    request_id: r.request_id,
    task_id: r.task_id,
    org_id: r.org_id as EventRow["org_id"],
    lane: r.lane as EventRow["lane"],
    actor_kind: r.actor_kind as EventRow["actor_kind"],
    agent: r.agent,
    model: r.model as EventRow["model"],
    fallback_from: r.fallback_from as EventRow["fallback_from"],
    action: r.action as EventRow["action"],
    saw_text: r.saw_text,
    args: obj(r.args),
    result: obj(r.result),
    ok: r.ok,
    duration_ms: r.duration_ms,
  };
}

export function toOrganisation(r: Row<"organisations">): Organisation {
  return {
    id: r.id as Organisation["id"],
    name: r.name,
    kind: r.kind as Organisation["kind"],
    external: r.external,
  };
}

export function toStockRow(r: Row<"stock">): StockRow {
  return {
    org_id: r.org_id as StockRow["org_id"],
    item_id: r.item_id,
    qty: r.qty,
    reserved: r.reserved,
    updated_at: iso(r.updated_at),
  };
}

export function toTransfer(r: Row<"transfers">): Transfer {
  return {
    id: r.id,
    request_id: r.request_id,
    from_org: r.from_org as Transfer["from_org"],
    to_org: r.to_org as Transfer["to_org"],
    item_id: r.item_id,
    qty: r.qty,
    status: r.status as Transfer["status"],
    created_at: iso(r.created_at),
    updated_at: iso(r.updated_at),
  };
}

export function toAlert(r: Row<"alerts">): Alert {
  return {
    id: r.id,
    request_id: r.request_id,
    org_id: r.org_id as Alert["org_id"],
    item_id: r.item_id,
    kind: r.kind as Alert["kind"],
    message: r.message,
    opened_at: iso(r.opened_at),
    resolved_at: isoOrNull(r.resolved_at),
  };
}
