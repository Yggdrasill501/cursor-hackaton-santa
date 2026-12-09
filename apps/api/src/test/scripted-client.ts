import type { ModelKey } from "@repo/contract";
import type {
  ChatClient,
  ChatMessage,
  ChatRequest,
  ChatTurn,
} from "../agents/models";

// Test-only stand-in for a model: plays each agent's happy path from what the agent was given.
// It exists so the runner can be tested without network; it is never used outside tests.

export type AgentId =
  "hq" | "prague" | "rovaniemi" | "card" | "logistics" | "finance";
export type Override = (req: ChatRequest) => ChatTurn | Promise<ChatTurn>;

function agentOf(req: ChatRequest): AgentId {
  const names = req.tools.map((t) => t.name);
  if (names.includes("get_request")) return "hq";
  if (names.includes("check_stock")) return "prague";
  if (names.includes("accept_transfer")) return "rovaniemi";
  if (names.includes("write_card")) return "card";
  if (names.includes("plan_route")) return "logistics";
  return "finance";
}

const text = (m: ChatMessage | undefined): string =>
  typeof m?.content === "string" ? m.content : "";

function field(messages: ChatMessage[], re: RegExp): string {
  const match = re.exec(text(messages[1]));
  if (!match?.[1]) throw new Error(`scripted client: no match for ${re}`);
  return match[1];
}

let n = 0;
const turn = (name: string, args: Record<string, unknown>): ChatTurn => ({
  content: null,
  tool_calls: [{ id: `call_${++n}`, name, arguments: JSON.stringify(args) }],
});

function lastToolResult(
  messages: ChatMessage[],
): { ok: boolean; data?: unknown } | null {
  const last = messages.at(-1);
  return last?.role === "tool" ? JSON.parse(text(last)) : null;
}

function happy(req: ChatRequest): ChatTurn {
  const { messages } = req;
  const turns = messages.filter((m) => m.role === "assistant").length;
  switch (agentOf(req)) {
    case "hq": {
      const request_id = Number(field(messages, /request (\d+)/));
      if (turns === 0) return turn("get_request", { request_id });
      if (turns === 1) {
        return turn("set_verdict", {
          request_id,
          verdict: "nice",
          reason: "[[CHILD_7]] was nice this year",
        });
      }
      return turn("create_order", { request_id, item_id: "robot-army" });
    }
    case "prague": {
      const request_id = Number(field(messages, /Request: (\d+)/));
      const item_id = field(messages, /item_id ([\w-]+)\)/);
      const last = messages.at(-1);
      if (turns === 0)
        return turn("check_stock", {
          org_id: "workshop-prague",
          item_query: item_id,
        });
      if (last?.role === "user" && text(last).includes("accepted")) {
        return turn("reserve_item", { request_id, item_id });
      }
      const prev = lastToolResult(messages) as {
        data?: {
          org_id: string;
          items: { item_id: string; available: number }[];
        };
      };
      const available =
        prev.data?.items.find((i) => i.item_id === item_id)?.available ?? 0;
      if (prev.data?.org_id === "workshop-prague") {
        return available > 0
          ? turn("reserve_item", { request_id, item_id })
          : turn("check_stock", {
              org_id: "workshop-rovaniemi",
              item_query: item_id,
            });
      }
      return turn("propose_transfer", {
        from_org: "workshop-rovaniemi",
        to_org: "workshop-prague",
        item_id,
        qty: 1,
      });
    }
    case "rovaniemi":
      return turn("accept_transfer", {
        transfer_id: Number(field(messages, /Transfer: (\d+)/)),
      });
    case "card": {
      const request_id = Number(field(messages, /Request: (\d+)/));
      const child = field(messages, /Child: (\S+)/);
      return turn("write_card", {
        request_id,
        text_with_tokens: `Dear ${child}, you were nice this year, so the elves built your gift. Ho ho ho!`,
      });
    }
    case "logistics":
      return turn("plan_route", {
        request_id: Number(field(messages, /Request: (\d+)/)),
        from_org: "workshop-prague",
        zone: field(messages, /Zone: (\S+)/),
        window: field(messages, /Window: (\S+)/),
      });
    case "finance": {
      const request_id = Number(field(messages, /Request: (\d+)/));
      if (turns === 0) {
        return turn("book_cost", {
          request_id,
          amount_eur: Number(field(messages, /Unit cost: (\d+)/)),
          memo: "Gift for [[CHILD_7]]",
        });
      }
      return turn("record_check", {
        request_id,
        check: "toy_safety",
        passed: true,
      });
    }
  }
}

/** Plays the happy path; an override keyed "agent" or "agent:model" replaces one agent's turns. */
export function scriptedClient(
  overrides: Partial<Record<string, Override>> = {},
): ChatClient & {
  calls: { agent: AgentId; model: ModelKey }[];
} {
  const calls: { agent: AgentId; model: ModelKey }[] = [];
  return {
    calls,
    async complete(req) {
      const agent = agentOf(req);
      calls.push({ agent, model: req.model });
      const override = overrides[`${agent}:${req.model}`] ?? overrides[agent];
      return override ? override(req) : happy(req);
    },
  };
}

/** Never answers; rejects when the attempt's signal aborts (a timeout). */
export const hang: Override = (req) =>
  new Promise((_, reject) => {
    req.signal.addEventListener("abort", () => reject(new Error("aborted")));
  });

/** Answers with text and no tool call. */
export const chatty: Override = () => ({
  content: "Happy to help!",
  tool_calls: [],
});
