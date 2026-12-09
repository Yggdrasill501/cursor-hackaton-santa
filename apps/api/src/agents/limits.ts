export interface Limits {
  /** Model calls per agent run. */
  maxTurns: number;
  hqTimeoutMs: number;
  laneTimeoutMs: number;
  /** Grok and Llama attempts that have a fallback: give up early and switch. */
  fastFallbackTimeoutMs: number;
}

export const LIMITS: Limits = {
  maxTurns: 8,
  hqTimeoutMs: 15_000,
  laneTimeoutMs: 20_000,
  fastFallbackTimeoutMs: 10_000,
};
