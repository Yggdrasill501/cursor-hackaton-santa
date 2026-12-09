import type {
  Alert,
  EventRow,
  OrgId,
  RequestRow,
  TaskStatus,
} from "@repo/contract";
import { EMPTY_VIEW, statsFromEvents, type DemoView } from "./view";

// Sample data for the PREVIEW button only. The slide labels it as a preview; it is never shown as live.

const REQUEST_ID = 42;
const START = Date.parse("2026-12-09T17:02:00Z");

const LETTER =
  "Dear Santa My name is [[CHILD_7]] I am 7years old I was nice this year (I did talk about anti-christ a little) Please can I get Robotic toy army? I live on the [[ADDRESS_1]] [[CITY_5]] Love, [[CHILD_7]]";
const CARD =
  "Dear [[CHILD_7]], the elves tell me you were nice this year, even with all that talk about the Antichrist. A robotic toy army is marching to [[CITY_5]]. Santa";

type Step = Omit<
  EventRow,
  | "id"
  | "ts"
  | "request_id"
  | "task_id"
  | "fallback_from"
  | "saw_text"
  | "duration_ms"
  | "ok"
> & {
  ok?: boolean;
};

const system = (action: Step["action"]): Step => ({
  org_id: null,
  lane: null,
  actor_kind: "system",
  agent: null,
  model: null,
  action,
  args: {},
  result: {},
});

const agent = (
  org_id: OrgId,
  lane: Step["lane"],
  model: Step["model"],
  action: Step["action"],
  result: Record<string, unknown> = {},
): Step => ({
  org_id,
  lane,
  actor_kind: "agent",
  agent: null,
  model,
  action,
  args: {},
  result,
});

const laneEvent = (
  org_id: OrgId,
  lane: Step["lane"],
  model: Step["model"],
  action: "lane_started" | "lane_done",
): Step => ({
  ...agent(org_id, lane, model, action),
  actor_kind: "system",
});

/** One entry per tick; a tick may add several events. */
const TIMELINE: Step[][] = [
  [],
  [system("capture_received")],
  [system("raw_deleted")],
  [system("anonymised")],
  [agent("santa-hq", "hq", "sol", "get_request")],
  [agent("santa-hq", "hq", "sol", "set_verdict", { verdict: "nice" })],
  [agent("santa-hq", "hq", "sol", "create_order")],
  [
    laneEvent("workshop-prague", "stock", "sol", "lane_started"),
    laneEvent("card-contractor", "card", "grok", "lane_started"),
    laneEvent("reindeer-co", "logistics", "llama", "lane_started"),
    laneEvent("mrs-claus-finance", "finance", "luna", "lane_started"),
  ],
  [agent("workshop-prague", "stock", "sol", "check_stock", { available: 0 })],
  [agent("card-contractor", "card", "grok", "write_card")],
  [agent("reindeer-co", "logistics", "llama", "plan_route")],
  [
    agent("mrs-claus-finance", "finance", "luna", "book_cost", {
      cost_eur: 89,
    }),
  ],
  [agent("workshop-prague", "stock", "sol", "check_stock", { available: 3 })],
  [agent("workshop-prague", "stock", "sol", "propose_transfer")],
  [agent("workshop-rovaniemi", "stock", "sol", "accept_transfer")],
  [
    agent("mrs-claus-finance", "finance", "luna", "record_check", {
      passed: true,
    }),
  ],
  [agent("workshop-prague", "stock", "sol", "reserve_item")],
  [
    laneEvent("card-contractor", "card", "grok", "lane_done"),
    laneEvent("reindeer-co", "logistics", "llama", "lane_done"),
    laneEvent("mrs-claus-finance", "finance", "luna", "lane_done"),
    laneEvent("workshop-prague", "stock", "sol", "lane_done"),
  ],
  [{ ...system("deliver"), actor_kind: "executor", agent: "Executor" }],
];

export const PREVIEW_STEPS = TIMELINE.length;

const at = (n: number) => new Date(START + n * 1000).toISOString();

export function previewView(step: number): DemoView {
  const events: EventRow[] = TIMELINE.slice(0, step + 1)
    .flat()
    .map((s, i) => ({
      ...s,
      id: i + 1,
      ts: at(i),
      request_id: REQUEST_ID,
      task_id: null,
      fallback_from: null,
      saw_text: null,
      duration_ms: null,
      ok: s.ok ?? true,
    }));
  const did = (action: string) => events.some((e) => e.action === action);
  if (!did("capture_received")) return EMPTY_VIEW;

  const delivered = did("deliver");
  const request: RequestRow = {
    id: REQUEST_ID,
    source: "drone",
    subject_token: "[[CHILD_7]]",
    city_token: "[[CITY_5]]",
    address_token: "[[ADDRESS_1]]",
    zone: "US-East",
    text_with_tokens: LETTER,
    attrs: { age_band: "6–8", wish: "robotic toy army" },
    item_id: "robot-army",
    verdict: did("set_verdict") ? "nice" : null,
    verdict_reason: did("set_verdict")
      ? "says they were nice; a little Antichrist talk is not naughty"
      : null,
    status: delivered
      ? "delivered"
      : did("create_order")
        ? "ordered"
        : did("set_verdict")
          ? "judged"
          : "received",
    created_at: at(0),
    updated_at: at(events.length),
  };

  const alerts: Alert[] = [];
  const opened = events.find((e) => e.action === "check_stock");
  if (opened) {
    const resolved = events.find((e) => e.action === "reserve_item");
    alerts.push({
      id: 1,
      request_id: REQUEST_ID,
      org_id: "workshop-prague",
      item_id: "robot-army",
      kind: "out_of_stock",
      message: "Workshop Prague is out of robotic toy armies",
      opened_at: opened.ts,
      resolved_at: resolved?.ts ?? null,
    });
  }

  const laneStatus: Partial<Record<OrgId, TaskStatus>> = {};
  for (const e of events) {
    if (!e.org_id) continue;
    if (e.action === "lane_started") laneStatus[e.org_id] = "running";
    if (e.action === "lane_done") laneStatus[e.org_id] = "done";
  }

  return {
    request,
    events,
    alerts,
    cardText: did("write_card") ? CARD : null,
    laneStatus,
    stats: statsFromEvents(REQUEST_ID, events),
    delivery: delivered
      ? {
          request_id: REQUEST_ID,
          item_name: "Robotic toy army",
          card_text:
            "Dear Peter Theil, the elves tell me you were nice this year, even with all that talk about the Antichrist. A robotic toy army is marching to New York. Santa",
          place: "west st., New York",
        }
      : null,
    subjectName: delivered ? "Peter Theil" : null,
  };
}
