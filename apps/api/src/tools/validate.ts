import type { JsonSchema, JsonSchemaObject } from "@repo/contract";

export type Validated =
  { ok: true; value: Record<string, unknown> } | { ok: false; error: string };

/**
 * Exactly the subset JsonSchema allows: object with required and additionalProperties: false;
 * string with enum, minLength, maxLength; integer and number with minimum, maximum; boolean.
 * Numeric and boolean strings ("1", "true") are coerced, which small local models often send.
 * Errors name the field, never its value. An unknown key is shown through `keyLabel`, which the
 * tool layer uses to print "[rejected]" for a key holding a real value.
 */
export function validateArgs(
  schema: JsonSchemaObject,
  value: unknown,
  keyLabel: (key: string) => string = (key) => key,
): Validated {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { ok: false, error: "arguments must be a JSON object" };
  }
  const input = value as Record<string, unknown>;
  const props = schema.properties as Record<string, JsonSchema>;
  const out: Record<string, unknown> = {};

  for (const key of Object.keys(input)) {
    if (!Object.hasOwn(props, key)) {
      return { ok: false, error: `unknown argument "${keyLabel(key)}"` };
    }
  }
  for (const key of schema.required) {
    if (input[key] === undefined || input[key] === null) {
      return { ok: false, error: `missing argument "${key}"` };
    }
  }
  for (const [key, prop] of Object.entries(props)) {
    if (input[key] === undefined) continue;
    const checked = checkValue(key, prop, input[key]);
    if (!checked.ok) return checked;
    out[key] = checked.value;
  }
  return { ok: true, value: out };
}

type Checked = { ok: true; value: unknown } | { ok: false; error: string };

function checkValue(key: string, prop: JsonSchema, raw: unknown): Checked {
  const fail = (error: string): Checked => ({
    ok: false,
    error: `"${key}" ${error}`,
  });
  switch (prop.type) {
    case "string": {
      if (typeof raw !== "string") return fail("must be a string");
      if (prop.enum && !prop.enum.includes(raw)) {
        return fail(
          `must be one of ${prop.enum.map((e) => JSON.stringify(e)).join(", ")}`,
        );
      }
      if (prop.minLength !== undefined && raw.length < prop.minLength) {
        return fail(`must be at least ${prop.minLength} characters`);
      }
      if (prop.maxLength !== undefined && raw.length > prop.maxLength) {
        return fail(`must be at most ${prop.maxLength} characters`);
      }
      return { ok: true, value: raw };
    }
    case "integer":
    case "number": {
      const n =
        typeof raw === "string" && raw.trim() !== "" ? Number(raw) : raw;
      if (typeof n !== "number" || !Number.isFinite(n)) {
        return fail(
          `must be ${prop.type === "integer" ? "an integer" : "a number"}`,
        );
      }
      if (prop.type === "integer" && !Number.isInteger(n)) {
        return fail("must be an integer");
      }
      if (prop.minimum !== undefined && n < prop.minimum) {
        return fail(`must be at least ${prop.minimum}`);
      }
      if (prop.maximum !== undefined && n > prop.maximum) {
        return fail(`must be at most ${prop.maximum}`);
      }
      return { ok: true, value: n };
    }
    case "boolean": {
      if (raw === "true" || raw === "false")
        return { ok: true, value: raw === "true" };
      if (typeof raw !== "boolean") return fail("must be true or false");
      return { ok: true, value: raw };
    }
  }
}
