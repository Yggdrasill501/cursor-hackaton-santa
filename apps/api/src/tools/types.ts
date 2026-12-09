import type {
  ModelKey,
  SystemAction,
  ToolContext,
  ToolInput,
  ToolName,
  ToolOutput,
} from "@repo/contract";
import type { DB, Selectable, Transaction } from "@repo/db";

/** The runner's context for one agent run: ToolContext plus the fallback it is running under. */
export interface RunContext extends ToolContext {
  fallback_from: ModelKey | null;
}

/** A rule the model broke. The message goes back to the model, so it holds tokens only. */
export class ToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ToolError";
  }
}

/** A system event (alert_opened, alert_resolved) written right after the tool's own event. */
export interface SideEvent {
  action: SystemAction;
  args: Record<string, unknown>;
  result: Record<string, unknown>;
}

export interface HandlerArgs<N extends ToolName> {
  ctx: RunContext;
  trx: Transaction<DB>;
  input: ToolInput<N>;
  /** The context's request, locked FOR UPDATE for the length of the call. */
  request: Selectable<DB["requests"]>;
}

export interface HandlerResult<N extends ToolName> {
  data: ToolOutput<N>;
  after?: SideEvent[];
}

export type Handler<N extends ToolName> = (
  args: HandlerArgs<N>,
) => Promise<HandlerResult<N>>;

export type Handlers = { [N in ToolName]: Handler<N> };
