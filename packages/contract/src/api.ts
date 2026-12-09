import type { EventRow, RequestAttrs, RequestSource } from "./domain";
import type { Token, TokenType } from "./tokens";

// Tokens only: polled by the control room straight from the browser.

/** GET /events?since=<id>&limit=200 */
export interface EventsResponse {
  events: EventRow[];
  /** Highest event ID returned (or the `since` passed in); send it back as `since`. */
  cursor: number;
}

/** GET /stats?request_id= */
export interface Stats {
  request_id: number;
  /** Distinct events.org_id for the request. */
  organisations: number;
  /**
   * Distinct events.model over successful agent tool calls (actor_kind "agent", ok = true), so a
   * model whose attempt failed before any tool call (a fallback) is not counted.
   */
  models: number;
  /** Events with actor_kind "agent", a ToolName action and ok = true. */
  actions: number;
  /** Distinct vault real values found in the request's shared rows. Should be 0. */
  names_seen: number;
}

// Intake: perception and the traffic script, inside the trust boundary.

export interface IntakeEntity {
  text: string;
  type: TokenType;
  start: number;
  end: number;
}

/** POST /intake */
export interface IntakeRequest {
  source: RequestSource;
  /** Raw transcript + letter text with real names. Goes to the vault only, never a shared table. */
  text: string;
  /** Persons already mapped to CHILD, NEVER_TOKENISE already dropped. */
  entities: IntakeEntity[];
  attrs?: RequestAttrs;
  capture?: { audio_seconds: number; frames: number; raw_deleted: boolean };
}

/** Sent by perception and the traffic script on POST /intake. */
export const INTAKE_KEY_HEADER = "x-intake-key";

export interface IntakeResponse {
  request_id: number;
  subject_token: Token;
  text_with_tokens: string;
}

// Viewer: real values. Require the header `x-viewer-key: $VIEWER_SECRET`,
// sent only from the control room's Next.js route handlers.

export const VIEWER_KEY_HEADER = "x-viewer-key";

/** POST /reveal */
export interface RevealRequest {
  tokens: Token[];
}

export interface RevealResponse {
  /** null = denied or unknown. */
  values: Record<Token, string | null>;
}

/** GET /requests/:id/delivery */
export interface DeliveryReveal {
  request_id: number;
  item_name: string;
  /** Detokenised card: "Dear Peter Theil, ..."; null if the card lane failed. */
  card_text: string | null;
  /** Real last hop, e.g. "west st., New York"; the town alone, or the zone, when there is less. */
  place: string;
}
