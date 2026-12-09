import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LANE_NAMES } from "./domain";
import {
  TOOL_DEFS,
  toolsForLane,
  type ToolInputs,
  type ToolName,
} from "./tools";

// Every ToolName, checked at compile time against ToolInputs.
const ALL_TOOLS = {
  get_request: true,
  set_verdict: true,
  create_order: true,
  check_stock: true,
  propose_transfer: true,
  accept_transfer: true,
  reserve_item: true,
  write_card: true,
  plan_route: true,
  book_cost: true,
  record_check: true,
} satisfies Record<keyof ToolInputs, true>;

describe("tools", () => {
  it("has one definition per ToolName", () => {
    assert.deepEqual(
      Object.keys(TOOL_DEFS).sort(),
      Object.keys(ALL_TOOLS).sort(),
    );
    for (const [key, def] of Object.entries(TOOL_DEFS)) {
      assert.equal(def.name, key as ToolName);
    }
  });

  it("uses closed object schemas whose required keys are declared", () => {
    for (const def of Object.values(TOOL_DEFS)) {
      const schema = def.input_schema;
      assert.equal(schema.type, "object", def.name);
      assert.equal(schema.additionalProperties, false, def.name);
      assert.deepEqual(
        [...schema.required].sort(),
        Object.keys(schema.properties).sort(),
        def.name,
      );
      assert.ok(def.lanes.length > 0, def.name);
    }
  });

  it("gives each lane only its own tools", () => {
    assert.deepEqual(
      toolsForLane("card").map((t) => t.name),
      ["write_card"],
    );
    assert.deepEqual(
      toolsForLane("hq").map((t) => t.name),
      ["get_request", "set_verdict", "create_order"],
    );
    assert.deepEqual(
      toolsForLane("logistics").map((t) => t.name),
      ["plan_route"],
    );
    const covered = new Set(LANE_NAMES.flatMap((l) => toolsForLane(l)));
    assert.equal(covered.size, Object.keys(TOOL_DEFS).length);
  });
});
