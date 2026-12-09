import {
  ORG_IDS,
  type ItemAttrs,
  type ItemId,
  type Lane,
  type ModelKey,
  type OrgId,
  type RequestAttrs,
  type TaskLane,
  type Verdict,
} from "./domain";
import type { CheckName } from "./lanes";
import type { Token } from "./tokens";

/** Injected by the runner, never chosen by the model. The tool layer enforces it. */
export interface ToolContext {
  request_id: number;
  task_id: number | null;
  org_id: OrgId;
  lane: Lane;
  model: ModelKey;
  agent: string;
}

export type ToolResult<T> =
  { ok: true; data: T } | { ok: false; error: string };

export interface ToolInputs {
  get_request: { request_id: number };
  set_verdict: { request_id: number; verdict: Verdict; reason: string };
  create_order: { request_id: number; item_id: ItemId };
  check_stock: { org_id: OrgId; item_query: string };
  propose_transfer: {
    from_org: OrgId;
    to_org: OrgId;
    item_id: ItemId;
    qty: number;
  };
  accept_transfer: { transfer_id: number };
  reserve_item: { request_id: number; item_id: ItemId };
  write_card: { request_id: number; text_with_tokens: string };
  plan_route: {
    request_id: number;
    from_org: OrgId;
    zone: string;
    window: string;
  };
  book_cost: { request_id: number; amount_eur: number; memo: string };
  record_check: { request_id: number; check: CheckName; passed: boolean };
}

export interface ToolOutputs {
  get_request: {
    request_id: number;
    subject_token: Token;
    text_with_tokens: string;
    attrs: RequestAttrs;
    zone: string;
    catalog: { item_id: ItemId; name: string; attrs: ItemAttrs }[];
  };
  set_verdict: { request_id: number; verdict: Verdict };
  create_order: {
    request_id: number;
    item_id: ItemId;
    task_ids: Record<TaskLane, number>;
  };
  check_stock: {
    org_id: OrgId;
    items: { item_id: ItemId; name: string; available: number }[];
  };
  propose_transfer: { transfer_id: number; status: "proposed" };
  accept_transfer: { transfer_id: number; status: "done" };
  reserve_item: { org_id: OrgId; item_id: ItemId; available_after: number };
  write_card: { task_id: number };
  plan_route: { from_org: OrgId; hops: string[]; zone: string; window: string };
  book_cost: { cost_eur: number };
  record_check: { check: CheckName; passed: boolean };
}

export type ToolName = keyof ToolInputs;
export type ToolInput<N extends ToolName> = ToolInputs[N];
export type ToolOutput<N extends ToolName> = ToolOutputs[N];

export type JsonSchema =
  | {
      type: "string";
      description?: string;
      enum?: readonly string[];
      minLength?: number;
      maxLength?: number;
    }
  | {
      type: "integer" | "number";
      description?: string;
      minimum?: number;
      maximum?: number;
    }
  | { type: "boolean"; description?: string };

/** What OpenAI, xAI and Ollama accept as a tool's input schema. */
export interface JsonSchemaObject<K extends string = string> {
  type: "object";
  properties: Record<K, JsonSchema>;
  required: K[];
  additionalProperties: false;
}

/** A single tool's argument names; any string for the ToolName union. */
type InputKey<N extends ToolName> = [ToolName] extends [N]
  ? string
  : keyof ToolInputs[N] & string;

export interface ToolDef<N extends ToolName = ToolName> {
  name: N;
  description: string;
  lanes: Lane[];
  input_schema: JsonSchemaObject<InputKey<N>>;
}

const requestId: JsonSchema = {
  type: "integer",
  minimum: 1,
  description: "The request ID from your brief.",
};
const itemId: JsonSchema = {
  type: "string",
  minLength: 1,
  description: 'Catalogue item ID, e.g. "robot-army".',
};
const orgId = (description: string): JsonSchema => ({
  type: "string",
  enum: ORG_IDS,
  description,
});

export const TOOL_DEFS: { [N in ToolName]: ToolDef<N> } = {
  get_request: {
    name: "get_request",
    description:
      "Read a tokenised letter to Santa and the gift catalogue. People and places appear as tokens like [[CHILD_7]].",
    lanes: ["hq"],
    input_schema: {
      type: "object",
      properties: { request_id: requestId },
      required: ["request_id"],
      additionalProperties: false,
    },
  },
  set_verdict: {
    name: "set_verdict",
    description:
      "Judge the child naughty or nice, with a short reason. Refer to people only by their tokens.",
    lanes: ["hq"],
    input_schema: {
      type: "object",
      properties: {
        request_id: requestId,
        verdict: { type: "string", enum: ["nice", "naughty"] },
        reason: {
          type: "string",
          minLength: 1,
          maxLength: 300,
          description: "At most 300 characters, tokens only.",
        },
      },
      required: ["request_id", "verdict", "reason"],
      additionalProperties: false,
    },
  },
  create_order: {
    name: "create_order",
    description:
      "Order a gift from the catalogue for a nice child. Starts the stock, card, logistics and finance lanes.",
    lanes: ["hq"],
    input_schema: {
      type: "object",
      properties: { request_id: requestId, item_id: itemId },
      required: ["request_id", "item_id"],
      additionalProperties: false,
    },
  },
  check_stock: {
    name: "check_stock",
    description:
      "Check available stock at your workshop or a partner workshop for items matching a query.",
    lanes: ["stock"],
    input_schema: {
      type: "object",
      properties: {
        org_id: orgId("Your organisation or a partner workshop."),
        item_query: {
          type: "string",
          minLength: 1,
          description: 'Item ID or words to match, e.g. "robot army".',
        },
      },
      required: ["org_id", "item_query"],
      additionalProperties: false,
    },
  },
  propose_transfer: {
    name: "propose_transfer",
    description:
      "Ask a partner workshop to send one item to your workshop. One item per request.",
    lanes: ["stock"],
    input_schema: {
      type: "object",
      properties: {
        from_org: orgId("The partner workshop that has the item."),
        to_org: orgId("Your own organisation."),
        item_id: itemId,
        qty: {
          type: "integer",
          minimum: 1,
          maximum: 1,
          description: "Always 1.",
        },
      },
      required: ["from_org", "to_org", "item_id", "qty"],
      additionalProperties: false,
    },
  },
  accept_transfer: {
    name: "accept_transfer",
    description:
      "Accept a transfer proposed to your workshop and send the items.",
    lanes: ["stock"],
    input_schema: {
      type: "object",
      properties: { transfer_id: { type: "integer", minimum: 1 } },
      required: ["transfer_id"],
      additionalProperties: false,
    },
  },
  reserve_item: {
    name: "reserve_item",
    description: "Reserve one item at your workshop for this request.",
    lanes: ["stock"],
    input_schema: {
      type: "object",
      properties: { request_id: requestId, item_id: itemId },
      required: ["request_id", "item_id"],
      additionalProperties: false,
    },
  },
  write_card: {
    name: "write_card",
    description:
      "Write the gift card. Address the child by their token, e.g. [[CHILD_7]], and keep every other token as it is.",
    lanes: ["card"],
    input_schema: {
      type: "object",
      properties: {
        request_id: requestId,
        text_with_tokens: {
          type: "string",
          minLength: 1,
          maxLength: 600,
          description:
            "At most 600 characters. Must contain the child's token.",
        },
      },
      required: ["request_id", "text_with_tokens"],
      additionalProperties: false,
    },
  },
  plan_route: {
    name: "plan_route",
    description:
      "Plan the sleigh route from the workshop holding the gift to the delivery zone.",
    lanes: ["logistics"],
    input_schema: {
      type: "object",
      properties: {
        request_id: requestId,
        from_org: orgId("The workshop the gift ships from."),
        zone: {
          type: "string",
          minLength: 1,
          description: 'Delivery zone from your brief, e.g. "CZ-South".',
        },
        window: {
          type: "string",
          minLength: 1,
          description:
            'Delivery window from your brief, e.g. "2026-12-24T18:00/2026-12-25T06:00".',
        },
      },
      required: ["request_id", "from_org", "zone", "window"],
      additionalProperties: false,
    },
  },
  book_cost: {
    name: "book_cost",
    description: "Book the cost of the gift in euros.",
    lanes: ["finance"],
    input_schema: {
      type: "object",
      properties: {
        request_id: requestId,
        amount_eur: { type: "integer", minimum: 0 },
        memo: {
          type: "string",
          minLength: 1,
          maxLength: 300,
          description: "Ledger memo, tokens only.",
        },
      },
      required: ["request_id", "amount_eur", "memo"],
      additionalProperties: false,
    },
  },
  record_check: {
    name: "record_check",
    description: "Record whether the gift passed a compliance check.",
    lanes: ["finance"],
    input_schema: {
      type: "object",
      properties: {
        request_id: requestId,
        check: { type: "string", enum: ["toy_safety"] },
        passed: { type: "boolean" },
      },
      required: ["request_id", "check", "passed"],
      additionalProperties: false,
    },
  },
};

export const TOOL_NAMES = Object.keys(TOOL_DEFS) as ToolName[];

export function isToolName(s: string): s is ToolName {
  return Object.hasOwn(TOOL_DEFS, s);
}

export function toolsForLane(lane: Lane): ToolDef[] {
  return Object.values(TOOL_DEFS).filter((def: ToolDef) =>
    def.lanes.includes(lane),
  );
}
