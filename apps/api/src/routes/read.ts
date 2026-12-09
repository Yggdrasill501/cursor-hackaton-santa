import {
  ORG_IDS,
  TASK_LANES,
  type EventsResponse,
  type OrgId,
  type TaskLane,
} from "@repo/contract";
import { db } from "@repo/db";
import type { FastifyInstance } from "fastify";
import {
  toAlert,
  toEventRow,
  toOrganisation,
  toRequestRow,
  toStockRow,
  toTask,
  toTransfer,
} from "../rows";
import { getStats } from "./stats";

// Tokens only, read-only, polled every second straight from the browser. Never touches the vault
// except through getStats' names_seen count.

export class BadQuery extends Error {
  readonly statusCode = 400;
}

function intParam(
  query: unknown,
  name: string,
  opts: { min: number; max?: number; fallback?: number },
): number {
  const raw = (query as Record<string, unknown> | undefined)?.[name];
  if (raw === undefined || raw === "") {
    if (opts.fallback !== undefined) return opts.fallback;
    throw new BadQuery(`${name} is required`);
  }
  const n = typeof raw === "string" && /^-?\d+$/.test(raw) ? Number(raw) : NaN;
  if (
    !Number.isSafeInteger(n) ||
    n < opts.min ||
    (opts.max !== undefined && n > opts.max)
  ) {
    const range =
      opts.max === undefined ? `>= ${opts.min}` : `${opts.min}-${opts.max}`;
    throw new BadQuery(`${name} must be an integer ${range}`);
  }
  return n;
}

function optionalInt(query: unknown, name: string): number | null {
  const raw = (query as Record<string, unknown> | undefined)?.[name];
  return raw === undefined || raw === ""
    ? null
    : intParam(query, name, { min: 1 });
}

const laneOrder = (lane: string) => TASK_LANES.indexOf(lane as TaskLane);
const orgOrder = (org: string) => ORG_IDS.indexOf(org as OrgId);

export function registerRead(app: FastifyInstance): void {
  // One poll per second per endpoint would drown the log at info level.
  const opts = { logLevel: "warn" as const };

  app.get("/requests", opts, async (request) => {
    const limit = intParam(request.query, "limit", {
      min: 1,
      max: 200,
      fallback: 50,
    });
    const rows = await db
      .selectFrom("requests")
      .selectAll()
      .orderBy("id", "desc")
      .limit(limit)
      .execute();
    return rows.map(toRequestRow);
  });

  app.get("/events", opts, async (request): Promise<EventsResponse> => {
    const since = intParam(request.query, "since", { min: 0, fallback: 0 });
    const limit = intParam(request.query, "limit", {
      min: 1,
      max: 500,
      fallback: 200,
    });
    const rows = await db
      .selectFrom("events")
      .selectAll()
      .where("id", ">", since)
      .orderBy("id", "asc")
      .limit(limit)
      .execute();
    const events = rows.map(toEventRow);
    return { events, cursor: events.at(-1)?.id ?? since };
  });

  app.get("/tasks", opts, async (request) => {
    const requestId = intParam(request.query, "request_id", { min: 1 });
    const rows = await db
      .selectFrom("tasks")
      .selectAll()
      .where("request_id", "=", requestId)
      .execute();
    return rows
      .sort((a, b) => laneOrder(a.lane) - laneOrder(b.lane))
      .map(toTask);
  });

  app.get("/stats", opts, async (request) => {
    const requestId = intParam(request.query, "request_id", { min: 1 });
    return getStats(db, requestId);
  });

  app.get("/orgs", opts, async () => {
    const rows = await db.selectFrom("organisations").selectAll().execute();
    return rows
      .sort((a, b) => orgOrder(a.id) - orgOrder(b.id))
      .map(toOrganisation);
  });

  app.get("/stock", opts, async () => {
    const rows = await db
      .selectFrom("stock")
      .selectAll()
      .orderBy("org_id")
      .orderBy("item_id")
      .execute();
    return rows.map(toStockRow);
  });

  app.get("/transfers", opts, async (request) => {
    const requestId = optionalInt(request.query, "request_id");
    let query = db.selectFrom("transfers").selectAll();
    query =
      requestId === null
        ? query.orderBy("id", "desc").limit(20)
        : query.where("request_id", "=", requestId).orderBy("id", "asc");
    return (await query.execute()).map(toTransfer);
  });

  app.get("/alerts", opts, async () => {
    const [open, resolved] = await Promise.all([
      db
        .selectFrom("alerts")
        .selectAll()
        .where("resolved_at", "is", null)
        .orderBy("id", "desc")
        .execute(),
      db
        .selectFrom("alerts")
        .selectAll()
        .where("resolved_at", "is not", null)
        .orderBy("id", "desc")
        .limit(10)
        .execute(),
    ]);
    return [...open, ...resolved].sort((a, b) => b.id - a.id).map(toAlert);
  });
}
