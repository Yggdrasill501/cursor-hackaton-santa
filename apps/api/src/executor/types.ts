import type { ItemId, OrgId, Token } from "@repo/contract";

export type MissingPart = "stock" | "card" | "route" | "finance";

/** The deliver event's result. Tokens only. */
export interface DeliverEventResult {
  subject_token: Token;
  item_id: ItemId;
  /** null = no stock moved. */
  stock: { org_id: OrgId; qty_after: number } | null;
  /** findTokens(card), [] if no card. */
  card_tokens: Token[];
  /** [address_token, city_token] that exist, in that order. */
  place_tokens: Token[];
  zone: string;
  missing: MissingPart[];
}

export type DeliverResult =
  | ({
      ok: true;
      request_id: number;
      already_delivered: false;
    } & DeliverEventResult)
  | { ok: true; request_id: number; already_delivered: true }
  | { ok: false; request_id: number; error: string };
