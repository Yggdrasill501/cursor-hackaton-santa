// Types shared between apps: API request and response shapes, domain entities.
// Keep this package free of runtime dependencies.

export * from "./api";
export * from "./domain";
export * from "./lanes";
export * from "./tokens";
export * from "./tools";

export interface Health {
  ok: boolean;
  database: boolean;
}
