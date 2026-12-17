/**
 * brand-voice.test.ts, unit tests for the owner-defined "never say" list:
 * parsing (`parseBannedPhrases`) and draft matching (`findBannedPhrases`).
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  MAX_BANNED_PHRASES,
  MAX_PHRASE_LENGTH,
  findBannedPhrases,
  parseBannedPhrases,
} from "../src/lib/brand-voice.ts";

// ---------------------------------------------------------------------------
// parseBannedPhrases
// ---------------------------------------------------------------------------

test("parseBannedPhrases: splits on newlines and commas, trims and collapses whitespace", () => {
  assert.deepEqual(parseBannedPhrases("cheap\nbest price\n  free   money "), [
    "cheap",
    "best price",
    "free money",
  ]);
  assert.deepEqual(parseBannedPhrases("cheap, best price ,free"), ["cheap", "best price", "free"]);
  assert.deepEqual(parseBannedPhrases("\n , cheap,\n\n  free   dessert , "), [
    "cheap",
    "free dessert",
  ]);
});

test("parseBannedPhrases: accepts JSON array strings and string arrays", () => {
  assert.deepEqual(parseBannedPhrases('["Never say", "Free money", 123]'), [
    "Never say",
    "Free money",
    "123",
  ]);
  // Invalid JSON that merely starts with "[" falls back to comma/newline splitting.
  assert.deepEqual(parseBannedPhrases("[not json"), ["[not json"]);
  assert.deepEqual(parseBannedPhrases(["Free money", "  Cheap  ", "", "FREE  MONEY"]), [
    "Free money",
    "Cheap",
  ]);
});

test("parseBannedPhrases: dedupes case-insensitively, keeping first casing and order", () => {
  assert.deepEqual(parseBannedPhrases("Best Price\nbest price\nBEST PRICE\ncheap\nCheap"), [
    "Best Price",
    "cheap",
  ]);
});

test("parseBannedPhrases: caps at 20 phrases and 60 characters each", () => {
  assert.equal(MAX_BANNED_PHRASES, 20);
  assert.equal(MAX_PHRASE_LENGTH, 60);

  const many = Array.from({ length: 25 }, (_, i) => `phrase ${i + 1}`).join("\n");
  const parsed = parseBannedPhrases(many);
  assert.equal(parsed.length, 20);
  assert.equal(parsed[0], "phrase 1");
  assert.equal(parsed[19], "phrase 20");

  const long = "a".repeat(80);
  const [truncated] = parseBannedPhrases(long);
  assert.equal(truncated.length, 60);
  assert.equal(truncated, "a".repeat(60));

  // Truncation happens before dedupe: two over-long phrases with the same 60-char prefix collapse.
  assert.deepEqual(parseBannedPhrases(`${"b".repeat(70)}\n${"b".repeat(65)}`), ["b".repeat(60)]);
});

test("parseBannedPhrases: null, undefined and empty inputs return []", () => {
  assert.deepEqual(parseBannedPhrases(null), []);
  assert.deepEqual(parseBannedPhrases(undefined), []);
  assert.deepEqual(parseBannedPhrases(""), []);
  assert.deepEqual(parseBannedPhrases("   \n , \n"), []);
  assert.deepEqual(parseBannedPhrases([]), []);
  assert.deepEqual(parseBannedPhrases(["", "   "]), []);
  assert.deepEqual(parseBannedPhrases("[]"), []);
});

// ---------------------------------------------------------------------------
// findBannedPhrases
// ---------------------------------------------------------------------------

test("findBannedPhrases: case-insensitive substring matches return original phrase casing", () => {
  assert.deepEqual(findBannedPhrases("Our CHEAP prices are unmatched", ["ChEaP", "best price"]), [
    "ChEaP",
  ]);
  assert.deepEqual(findBannedPhrases("You get a FREE DESSERT today", [" free dessert "]), [
    "free dessert",
  ]);
});

test("findBannedPhrases: multiple hits, dedupe, and no hits", () => {
  assert.deepEqual(
    findBannedPhrases("Free money and cheap deals for you", ["cheap", "free money"]),
    ["cheap", "free money"],
  );
  assert.deepEqual(findBannedPhrases("cheap and CHEAP again", ["cheap", "Cheap", " CHEAP "]), [
    "cheap",
  ]);
  assert.deepEqual(
    findBannedPhrases("Thank you for visiting our restaurant", ["cheap", "free money"]),
    [],
  );
});

test("findBannedPhrases: empty or missing inputs return []", () => {
  assert.deepEqual(findBannedPhrases("", ["cheap"]), []);
  assert.deepEqual(findBannedPhrases(null, ["cheap"]), []);
  assert.deepEqual(findBannedPhrases(undefined, ["cheap"]), []);
  assert.deepEqual(findBannedPhrases("cheap", []), []);
  assert.deepEqual(findBannedPhrases("cheap", null), []);
  assert.deepEqual(findBannedPhrases("cheap", undefined), []);
  assert.deepEqual(findBannedPhrases("cheap", ["", "   "]), []);
});
