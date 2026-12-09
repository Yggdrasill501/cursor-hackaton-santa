import type { ItemId, Lane, ModelKey, OrgId, TaskLane } from "./domain";
import type { Token } from "./tokens";

/** Provider model IDs are config in apps/api; the contract only knows these keys. */
export const MODELS: Record<ModelKey, { label: string; local: boolean }> = {
  sonnet: { label: "Claude Sonnet", local: false },
  haiku: { label: "Claude Haiku", local: false },
  grok: { label: "Grok", local: false },
  llama: { label: "Llama 3.1 8B", local: true },
};

export interface LaneConfig {
  org: OrgId;
  model: ModelKey;
  fallback: ModelKey | null;
  /** Organisations the lane may act with (the stock lane's second workshop). */
  partners?: OrgId[];
}

/**
 * Live letters. Requests with source "traffic" run every lane on "haiku".
 * The stock lane runs two agents: the home workshop proposes, the partner accepts.
 */
export const LANES: Record<Lane, LaneConfig> = {
  hq: { org: "santa-hq", model: "sonnet", fallback: null },
  stock: {
    org: "workshop-prague",
    model: "sonnet",
    fallback: null,
    partners: ["workshop-rovaniemi"],
  },
  card: { org: "card-contractor", model: "grok", fallback: "sonnet" },
  logistics: { org: "reindeer-co", model: "llama", fallback: "haiku" },
  finance: { org: "mrs-claus-finance", model: "haiku", fallback: null },
};

export const TRAFFIC_MODEL: ModelKey = "haiku";

/** Built by the tool layer in create_order and stored in tasks.input. The only data each lane gets. */
export interface LaneBriefs {
  stock: {
    request_id: number;
    item_id: ItemId;
    item_name: string;
    home_org: OrgId;
    partner_orgs: OrgId[];
  };
  card: {
    request_id: number;
    subject_token: Token;
    text_with_tokens: string;
    item_name: string;
  };
  logistics: {
    request_id: number;
    item_name: string;
    zone: string;
    /** "2026-12-24T18:00/2026-12-25T06:00" */
    window: string;
  };
  finance: {
    request_id: number;
    item_id: ItemId;
    item_name: string;
    unit_cost_eur: number;
  };
}
export type LaneBrief<L extends TaskLane> = LaneBriefs[L];

export type CheckName = "toy_safety";

export interface TaskOutputs {
  stock: { reserved_at: OrgId; transfer_id: number | null };
  card: { text_with_tokens: string };
  logistics: { from_org: OrgId; hops: string[]; zone: string; window: string };
  finance: {
    cost_eur: number;
    memo: string;
    checks: { check: CheckName; passed: boolean }[];
  };
}
export type TaskOutput<L extends TaskLane> = TaskOutputs[L];

export const DELIVERY_WINDOW = "2026-12-24T18:00/2026-12-25T06:00";
