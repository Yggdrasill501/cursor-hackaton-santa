import {
  isToolName,
  LANES,
  type Alert,
  type DeliveryReveal,
  type EventRow,
  type ModelKey,
  type OrgId,
  type RequestRow,
  type Stats,
  type TaskStatus,
} from "@repo/contract";

/** Everything the demo slide draws. Live data and the preview both produce this. */
export interface DemoView {
  request: RequestRow | null;
  /** Events of `request`, oldest first. */
  events: EventRow[];
  alerts: Alert[];
  /** The card Grok wrote, tokens only. */
  cardText: string | null;
  laneStatus: Partial<Record<OrgId, TaskStatus>>;
  stats: Stats | null;
  /** Real values, from the vault through /api/viewer. */
  delivery: DeliveryReveal | null;
  subjectName: string | null;
}

export const EMPTY_VIEW: DemoView = {
  request: null,
  events: [],
  alerts: [],
  cardText: null,
  laneStatus: {},
  stats: null,
  delivery: null,
  subjectName: null,
};

export const ORGS: { id: OrgId; name: string; model: ModelKey }[] = [
  { id: "santa-hq", name: "Santa HQ", model: LANES.hq.model },
  { id: "workshop-prague", name: "Workshop Prague", model: LANES.stock.model },
  {
    id: "workshop-rovaniemi",
    name: "Workshop Rovaniemi",
    model: LANES.stock.model,
  },
  { id: "card-contractor", name: "Card contractor", model: LANES.card.model },
  { id: "reindeer-co", name: "Reindeer Co.", model: LANES.logistics.model },
  {
    id: "mrs-claus-finance",
    name: "Mrs Claus Finance",
    model: LANES.finance.model,
  },
];

export type OrgState = "idle" | "working" | "done" | "alert";

export function orgState(view: DemoView, org: OrgId): OrgState {
  if (view.alerts.some((a) => a.org_id === org && !a.resolved_at))
    return "alert";
  const lane = view.laneStatus[org];
  if (lane === "failed") return "alert";
  if (lane === "done") return "done";
  if (lane === "running") return "working";
  const acted = view.events.some((e) => e.org_id === org);
  if (!acted) return "idle";
  if (view.request?.status === "delivered") return "done";
  if (
    org === "santa-hq" &&
    view.events.some((e) => e.action === "create_order")
  )
    return "done";
  return "working";
}

export function lastEvent(view: DemoView, org: OrgId): EventRow | undefined {
  return view.events.findLast(
    (e) => e.org_id === org && e.actor_kind === "agent",
  );
}

/** Same counting rules as GET /stats, for the preview. names_seen stays 0: preview text has no real values. */
export function statsFromEvents(requestId: number, events: EventRow[]): Stats {
  return {
    request_id: requestId,
    organisations: new Set(events.flatMap((e) => (e.org_id ? [e.org_id] : [])))
      .size,
    models: new Set(events.flatMap((e) => (e.model ? [e.model] : []))).size,
    actions: events.filter(
      (e) => e.actor_kind === "agent" && e.ok && isToolName(e.action),
    ).length,
    names_seen: 0,
  };
}
