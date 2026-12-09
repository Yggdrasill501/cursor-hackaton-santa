import type { LaneBriefs } from "@repo/contract";

// English prompts, no personal data: they are part of saw_text ("What Grok saw").

export type AgentKey =
  "hq" | "prague" | "rovaniemi" | "card" | "logistics" | "finance";

function preamble(agent: string, organisation: string): string {
  return (
    `You are the ${agent} of ${organisation}, one of six organisations in Santa's Christmas supply chain. ` +
    "People and places appear as tokens like [[CHILD_7]] or [[CITY_2]]. " +
    "You will never know who or where they are, and you must not guess. " +
    "Copy tokens exactly as written, including the brackets. " +
    "Act only through your tools. When your job is done, stop."
  );
}

const JOBS: Record<AgentKey, string> = {
  hq:
    "Read the letter with get_request. Judge nice or naughty from what the child did, and give a short reason using tokens. " +
    "Naughty means the letter describes hurting, stealing or lying; small confessions are still nice. " +
    "If nice, order the one catalogue item that best matches the wish and the age band with create_order.",
  prague:
    "Check your own stock for the item first. If you have one available, reserve it with reserve_item. " +
    "If not, check your partner workshop, ask it for exactly 1 with propose_transfer, " +
    "wait for it to be accepted, then reserve it with reserve_item.",
  rovaniemi:
    "Workshop Prague asked you for stock. Accept the transfer in your brief with accept_transfer.",
  card:
    "Write one warm gift card with write_card, at most 600 characters, addressed to the child token, " +
    "mentioning the good deed from the letter and the gift. Keep every token exactly as written. Do not invent names.",
  logistics:
    'Plan one route. Pickup is always at workshop-prague. Call plan_route once with from_org "workshop-prague" ' +
    "and the zone and window from your brief, copied exactly.",
  finance:
    "Book the item's unit cost in whole euros with a short memo using book_cost, then record the toy_safety check with record_check. " +
    "Every catalogue item is certified toy-safe for its age band, so it passes unless your brief says otherwise.",
};

export function systemPrompt(
  key: AgentKey,
  agent: string,
  organisation: string,
): string {
  return `${preamble(agent, organisation)}\n\n${JOBS[key]}`;
}

export function hqUser(requestId: number): string {
  return `New letter: request ${requestId}. Read it with get_request, judge it, and order a gift if it is nice.`;
}

// Briefs render as plain labelled lines, which small models copy more reliably than JSON.

export function stockUser(b: LaneBriefs["stock"]): string {
  return [
    `Request: ${b.request_id}`,
    `Gift: ${b.item_name} (item_id ${b.item_id})`,
    `Your workshop: ${b.home_org}`,
    `Partner workshop: ${b.partner_orgs.join(", ")}`,
  ].join("\n");
}

export function rovaniemiUser(t: {
  transfer_id: number;
  item_name: string;
  item_id: string;
  qty: number;
  to_org: string;
}): string {
  return [
    `Transfer: ${t.transfer_id}`,
    `Item: ${t.item_name} (item_id ${t.item_id})`,
    `Quantity: ${t.qty}`,
    `Requested by: ${t.to_org}`,
  ].join("\n");
}

export function transferAccepted(t: {
  transfer_id: number;
  item_name: string;
}): string {
  return `Transfer ${t.transfer_id} accepted: Workshop Rovaniemi sent 1 ${t.item_name}. It is now in your stock.`;
}

export function cardUser(b: LaneBriefs["card"]): string {
  return [
    `Request: ${b.request_id}`,
    `Child: ${b.subject_token}`,
    `Gift: ${b.item_name}`,
    "Letter:",
    b.text_with_tokens,
  ].join("\n");
}

export function logisticsUser(b: LaneBriefs["logistics"]): string {
  return [
    `Request: ${b.request_id}`,
    `Gift: ${b.item_name}`,
    `Zone: ${b.zone}`,
    `Window: ${b.window}`,
  ].join("\n");
}

export function financeUser(b: LaneBriefs["finance"]): string {
  return [
    `Request: ${b.request_id}`,
    `Gift: ${b.item_name} (item_id ${b.item_id})`,
    `Unit cost: ${b.unit_cost_eur} EUR`,
  ].join("\n");
}

/** saw_text: the system and user messages exactly as sent. */
export function sawText(system: string, user: string): string {
  return `SYSTEM:\n${system}\n\nUSER:\n${user}`;
}
