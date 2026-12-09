import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { TOOL_DEFS } from "@repo/contract";
import { validateArgs } from "./validate";

describe("validateArgs", () => {
  const verdict = TOOL_DEFS.set_verdict.input_schema;

  it("accepts valid arguments", () => {
    assert.deepEqual(
      validateArgs(verdict, { request_id: 1, verdict: "nice", reason: "kind" }),
      {
        ok: true,
        value: { request_id: 1, verdict: "nice", reason: "kind" },
      },
    );
  });

  it("names the field without echoing the value", () => {
    const cases: [unknown, RegExp][] = [
      [[], /JSON object/],
      [{ request_id: 1, verdict: "nice" }, /missing argument "reason"/],
      [
        { request_id: 1, verdict: "nice", reason: "x", extra: 1 },
        /unknown argument "extra"/,
      ],
      [
        { request_id: 1, verdict: "great", reason: "x" },
        /"verdict" must be one of "nice", "naughty"/,
      ],
      [
        { request_id: 0, verdict: "nice", reason: "x" },
        /"request_id" must be at least 1/,
      ],
      [
        { request_id: 1.5, verdict: "nice", reason: "x" },
        /"request_id" must be an integer/,
      ],
      [
        { request_id: 1, verdict: "nice", reason: "" },
        /"reason" must be at least 1 characters/,
      ],
      [
        { request_id: 1, verdict: "nice", reason: "x".repeat(301) },
        /"reason" must be at most 300/,
      ],
    ];
    for (const [input, error] of cases) {
      const result = validateArgs(verdict, input);
      assert.equal(result.ok, false);
      assert.match(!result.ok ? result.error : "", error);
    }
  });

  it("shows unknown keys through keyLabel", () => {
    const result = validateArgs(
      verdict,
      { request_id: 1, verdict: "nice", reason: "x", Peter: 1 },
      (key) => (key === "Peter" ? "[rejected]" : key),
    );
    assert.deepEqual(result, {
      ok: false,
      error: 'unknown argument "[rejected]"',
    });
  });

  it("coerces numeric and boolean strings", () => {
    assert.deepEqual(
      validateArgs(TOOL_DEFS.record_check.input_schema, {
        request_id: "3",
        check: "toy_safety",
        passed: "true",
      }),
      { ok: true, value: { request_id: 3, check: "toy_safety", passed: true } },
    );
    const qty = validateArgs(TOOL_DEFS.propose_transfer.input_schema, {
      from_org: "workshop-rovaniemi",
      to_org: "workshop-prague",
      item_id: "robot-army",
      qty: 2,
    });
    assert.equal(qty.ok, false);
  });
});
