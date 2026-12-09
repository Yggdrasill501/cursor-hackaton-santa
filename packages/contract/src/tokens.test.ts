import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  containsValue,
  displayText,
  displayToken,
  findTokens,
  formatToken,
  isNeverTokenised,
  isToken,
  normalizeValue,
  parseToken,
} from "./tokens";

describe("tokens", () => {
  it("formats, parses and displays round-trip", () => {
    const token = formatToken("CHILD", 7);
    assert.equal(token, "[[CHILD_7]]");
    assert.deepEqual(parseToken(token), { type: "CHILD", n: 7 });
    assert.equal(displayToken(token), "Child_7");
    assert.equal(displayToken("[[ADDRESS_1]]"), "Address_1");
  });

  it("rejects malformed tokens", () => {
    assert.equal(parseToken("[[FOO_1]]"), null);
    assert.equal(parseToken("[[CHILD_0]]"), null);
    assert.equal(parseToken("[[CHILD_7]] "), null);
    assert.equal(isToken("Child_7"), false);
    assert.throws(() => formatToken("CHILD", 0));
  });

  it("finds unique tokens in order of appearance", () => {
    const text =
      "Dear [[CHILD_7]], the elves in [[CITY_2]] say [[CHILD_7]] shared with [[CHILD_8]] [[FOO_1]]";
    assert.deepEqual(findTokens(text), [
      "[[CHILD_7]]",
      "[[CITY_2]]",
      "[[CHILD_8]]",
    ]);
    // The global regex must not leak state between calls.
    assert.equal(findTokens(text).length, 3);
  });

  it("displays text for humans", () => {
    assert.equal(
      displayText("Dear [[CHILD_7]] from [[CITY_2]]"),
      "Dear Child_7 from City_2",
    );
  });

  it("normalises case, diacritics and whitespace", () => {
    assert.equal(normalizeValue("TOMÁŠ "), "tomas");
    assert.equal(normalizeValue("TOMÁŠ "), normalizeValue("Tomas"));
    assert.equal(normalizeValue("  Vánoční   24 "), "vanocni 24");
  });

  it("matches values as whole words", () => {
    assert.equal(containsValue("Dear Tomas,", "Tomáš"), true);
    assert.equal(containsValue("Tomasz", "Tomáš"), false);
    assert.equal(
      containsValue("I live at VÁNOČNÍ  24, Brno", "Vánoční 24"),
      true,
    );
    assert.equal(containsValue("anything", ""), false);
  });

  it("never tokenises Santa and his helpers", () => {
    assert.equal(isNeverTokenised("Santa"), true);
    assert.equal(isNeverTokenised("Mrs Claus"), true);
    assert.equal(isNeverTokenised("JEZISEK"), true);
    assert.equal(isNeverTokenised("Tomáš"), false);
  });

  it("never tokenises Santa's own sites", () => {
    for (const site of ["Prague", "PRAHA", "rovaniemi"]) {
      assert.equal(isNeverTokenised(site), true, site);
    }
    assert.equal(isNeverTokenised("Brno"), false);
  });
});
