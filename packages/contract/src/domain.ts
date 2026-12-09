import type { LaneBrief, TaskOutput } from "./lanes";
import type { Token } from "./tokens";
import type { ToolName } from "./tools";

export const ORG_IDS = [
  "santa-hq",
  "workshop-prague",
  "workshop-rovaniemi",
  "card-contractor",
  "reindeer-co",
  "mrs-claus-finance",
] as const;
export type OrgId = (typeof ORG_IDS)[number];

export type OrgKind =
  "hq" | "workshop" | "contractor" | "logistics" | "finance";

export interface Organisation {
  id: OrgId;
  name: string;
  kind: OrgKind;
  external: boolean;
}

/** Seeded: "robot-army", "red-bike", ... */
export type ItemId = string;

export interface ItemAttrs {
  colour?: string;
  ages?: string;
}

export interface Item {
  id: ItemId;
  name: string;
  attrs: ItemAttrs;
  unit_cost_eur: number;
}

/** available = qty - reserved */
export interface StockRow {
  org_id: OrgId;
  item_id: ItemId;
  qty: number;
  reserved: number;
  updated_at: string;
}

export const MODEL_KEYS = ["sol", "luna", "grok", "llama"] as const;
export type ModelKey = (typeof MODEL_KEYS)[number];

export const LANE_NAMES = [
  "hq",
  "stock",
  "card",
  "logistics",
  "finance",
] as const;
export type Lane = (typeof LANE_NAMES)[number];

/** One task row per TaskLane per request. */
export const TASK_LANES = ["stock", "card", "logistics", "finance"] as const;
export type TaskLane = (typeof TASK_LANES)[number];

/** "drone" = the live letter, highlighted. */
export type RequestSource = "drone" | "traffic";
export type Verdict = "nice" | "naughty";
export type RequestStatus =
  "received" | "judged" | "ordered" | "delivered" | "failed";

export interface RequestAttrs {
  age_band?: string;
  wish?: string;
}

export interface RequestRow {
  id: number;
  source: RequestSource;
  subject_token: Token;
  /** [[CITY_5]] */
  city_token: Token | null;
  /** [[ADDRESS_1]]; only the live prop letter has one. */
  address_token: Token | null;
  /** Generalised from the city, e.g. "US-East". Plain text, not a token. */
  zone: string;
  text_with_tokens: string;
  attrs: RequestAttrs;
  item_id: ItemId | null;
  verdict: Verdict | null;
  verdict_reason: string | null;
  status: RequestStatus;
  created_at: string;
  updated_at: string;
}

export type TransferStatus = "proposed" | "done" | "rejected";

export interface Transfer {
  id: number;
  request_id: number | null;
  from_org: OrgId;
  to_org: OrgId;
  item_id: ItemId;
  qty: number;
  status: TransferStatus;
  created_at: string;
  updated_at: string;
}

export type TaskStatus = "queued" | "running" | "done" | "failed";

export interface Task<L extends TaskLane = TaskLane> {
  id: number;
  request_id: number;
  lane: L;
  org_id: OrgId;
  /** The model that actually ran. */
  model: ModelKey;
  fallback_from: ModelKey | null;
  status: TaskStatus;
  /** The lane brief: everything this lane was given ("What Grok saw"). */
  input: LaneBrief<L>;
  output: TaskOutput<L> | null;
  error: string | null;
  started_at: string | null;
  finished_at: string | null;
}

export type AlertKind = "out_of_stock";

export interface Alert {
  id: number;
  request_id: number | null;
  org_id: OrgId;
  item_id: ItemId;
  kind: AlertKind;
  /** "Workshop Prague is out of robotic toy armies" */
  message: string;
  opened_at: string;
  resolved_at: string | null;
}

export type ActorKind = "agent" | "executor" | "system";

export type SystemAction =
  | "capture_received"
  | "raw_deleted"
  | "anonymised"
  | "lane_started"
  | "lane_done"
  | "lane_failed"
  | "model_fallback"
  | "alert_opened"
  | "alert_resolved";

/** "unknown_tool": an agent called a name that is not a tool (the name is kept in args only). */
export type EventAction = ToolName | "deliver" | "unknown_tool" | SystemAction;

export interface EventRow {
  id: number;
  ts: string;
  request_id: number | null;
  task_id: number | null;
  org_id: OrgId | null;
  lane: Lane | null;
  actor_kind: ActorKind;
  /** "Workshop Prague agent", "Executor" */
  agent: string | null;
  /** null = no model (executor, system). */
  model: ModelKey | null;
  fallback_from: ModelKey | null;
  action: EventAction;
  /** Set on lane_started: the rendered brief the model got. */
  saw_text: string | null;
  args: Record<string, unknown>;
  result: Record<string, unknown>;
  ok: boolean;
  duration_ms: number | null;
}
