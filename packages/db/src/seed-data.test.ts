import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { normalizeValue } from "@repo/contract";
import {
  CITY_ALIASES,
  CITY_ZONES,
  FALLBACK_ZONE,
  ITEMS,
  ORGANISATIONS,
  SEEDED_CITIES,
  STOCK,
  VAULT_SEED,
  zoneForCity,
} from "./seed-data";

describe("seed data", () => {
  it("has six organisations and robot armies only in Rovaniemi", () => {
    assert.equal(ORGANISATIONS.length, 6);
    const armies = STOCK.filter((s) => s.item_id === "robot-army");
    assert.deepEqual(
      armies.map((s) => [s.org_id, s.qty]),
      [
        ["workshop-prague", 0],
        ["workshop-rovaniemi", 3],
      ],
    );
  });

  it("only stocks known items at workshops", () => {
    const itemIds = new Set(ITEMS.map((i) => i.id));
    const workshops = new Set(
      ORGANISATIONS.filter((o) => o.kind === "workshop").map((o) => o.id),
    );
    for (const row of STOCK) {
      assert.ok(itemIds.has(row.item_id), row.item_id);
      assert.ok(workshops.has(row.org_id), row.org_id);
    }
  });

  it("pins the vault so the live letter gets CHILD_7 and CITY_5", () => {
    assert.equal(VAULT_SEED.length, 11);
    assert.equal(VAULT_SEED.filter((r) => r.type === "CHILD").length, 6);
    assert.equal(VAULT_SEED.filter((r) => r.type === "ADDRESS").length, 0);
    const brno = VAULT_SEED.find((r) => r.real_value === "Brno");
    assert.equal(brno?.token, "[[CITY_2]]");
    const newYork = VAULT_SEED.find((r) => r.real_value === "New York");
    assert.equal(newYork?.token, "[[CITY_5]]");
  });

  it("zones every seeded city and aliases only to seeded cities", () => {
    for (const city of SEEDED_CITIES) {
      assert.ok(CITY_ZONES[city], city);
    }
    const seeded = new Set(SEEDED_CITIES.map(normalizeValue));
    for (const target of Object.values(CITY_ALIASES)) {
      assert.ok(seeded.has(normalizeValue(target)), target);
    }
  });

  it("resolves zones through aliases and normalisation", () => {
    assert.equal(zoneForCity("Brno"), "CZ-South");
    assert.equal(zoneForCity("brne"), "CZ-South");
    assert.equal(zoneForCity("PLZEN"), "CZ-West");
    assert.equal(zoneForCity("Praha"), FALLBACK_ZONE);
    assert.equal(zoneForCity("NY"), "US-East");
    assert.equal(zoneForCity("n.y."), "US-East");
  });
});
