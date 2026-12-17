/**
 * csv-import.test.ts, unit tests for the RFC-4180 CSV parser and review
 * import validation (`src/lib/csv-import.ts`), including export round-trips
 * through `buildReviewsCsv` (`src/lib/csv.ts`).
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  CsvImportError,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_ROWS,
  parseCsv,
  parseReviewCsv,
} from "../src/lib/csv-import.ts";
import { buildReviewsCsv } from "../src/lib/csv.ts";
import type { ReviewData } from "../src/types/reviewdesk.ts";

function review(overrides: Partial<ReviewData>): ReviewData {
  return {
    id: "r1",
    source: "demo",
    externalId: null,
    stars: 5,
    text: "Great food",
    author: "Demo Reviewer",
    date: "2026-10-17",
    hasReply: false,
    replyText: null,
    replyMode: null,
    repliedAt: null,
    triage: null,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// parseCsv, RFC 4180
// ---------------------------------------------------------------------------

test("parseCsv: quoted commas, escaped quotes, embedded newlines", () => {
  assert.deepEqual(parseCsv('a,"b,c",d'), [["a", "b,c", "d"]]);
  assert.deepEqual(parseCsv('"He said ""hi""",ok'), [['He said "hi"', "ok"]]);
  assert.deepEqual(parseCsv('"line1\nline2",next'), [["line1\nline2", "next"]]);
  assert.deepEqual(parseCsv('"line1\r\nline2",next'), [["line1\r\nline2", "next"]]);
  assert.deepEqual(parseCsv('""'), [[""]]);
});

test("parseCsv: CRLF, LF and CR row separators; BOM; trailing blank lines stripped", () => {
  assert.deepEqual(parseCsv("a,b\r\nc,d\ne,f\rg,h"), [
    ["a", "b"],
    ["c", "d"],
    ["e", "f"],
    ["g", "h"],
  ]);
  assert.deepEqual(parseCsv("\uFEFFa,b\nc,d\n"), [
    ["a", "b"],
    ["c", "d"],
  ]);
  assert.deepEqual(parseCsv("a,b\r\nc,d\r\n"), [
    ["a", "b"],
    ["c", "d"],
  ]);
  // Blank lines in the middle stay as single empty fields; trailing ones vanish.
  assert.deepEqual(parseCsv("a,b\n\nc,d\n\n"), [["a", "b"], [""], ["c", "d"]]);
});

test("parseCsv: unterminated quoted field throws CsvImportError", () => {
  assert.throws(
    () => parseCsv('a,b\n"unterminated'),
    (err: unknown) =>
      err instanceof CsvImportError &&
      err.status === 400 &&
      err.message === "Row 2: unterminated quoted field.",
  );
  assert.throws(
    () => parseCsv('"no closing quote'),
    (err: unknown) =>
      err instanceof CsvImportError && err.message === "Row 1: unterminated quoted field.",
  );
});

// ---------------------------------------------------------------------------
// Export → import round-trip
// ---------------------------------------------------------------------------

test("buildReviewsCsv -> parseReviewCsv round-trips quoted, multiline and Urdu reviews exactly", () => {
  const reviews = [
    review({
      id: "r1",
      stars: 4,
      text: "Khana thanda tha, 40 minute baad order mila.",
      author: "Ali, Raza",
      date: "2026-10-17",
    }),
    review({
      id: "r2",
      stars: 5,
      text: "کھانا اچھا تھا مگر سروس سست تھی",
      author: "عائشہ",
      date: "2026-10-18",
      source: "imported",
    }),
    review({
      id: "r3",
      stars: 2,
      text: 'He said "never again"\nand left early',
      author: "Sara",
      date: "2026-10-19",
    }),
    review({
      id: "r4",
      stars: null,
      text: "Text with no star rating",
      author: "Imported",
      date: "2026-10-20",
    }),
    review({
      id: "r5",
      stars: 1,
      text: "Line one\r\nline two",
      author: "Bilal",
      date: "2026-10-21",
    }),
  ];

  const csv = buildReviewsCsv(reviews);
  assert.equal(csv.split("\n")[0], "stars,text,author,date,source");
  assert.ok(csv.includes('"Khana thanda tha, 40 minute baad order mila."'));
  assert.ok(csv.includes('""never again""'));
  assert.ok(csv.includes("کھانا اچھا تھا مگر سروس سست تھی"));

  const rows = parseReviewCsv(csv, { today: "2026-12-17" });
  assert.equal(rows.length, reviews.length);
  assert.deepEqual(
    rows,
    reviews.map((r) => ({
      stars: r.stars,
      text: r.text,
      author: r.author,
      date: r.date,
    })),
  );
});

// ---------------------------------------------------------------------------
// parseReviewCsv validation and defaults
// ---------------------------------------------------------------------------

test("parseReviewCsv: accepts stars 1-5 and rejects 0, 6 and non-integers", () => {
  const ok = parseReviewCsv("1,a\n2,b\n3,c\n4,d\n5,e", { today: "2026-12-17" });
  assert.deepEqual(
    ok.map((r) => r.stars),
    [1, 2, 3, 4, 5],
  );

  for (const bad of ["0", "6", "4.5", "abc", "-1", "10", "5.0"]) {
    assert.throws(
      () => parseReviewCsv(`${bad},text`),
      (err: unknown) =>
        err instanceof CsvImportError &&
        err.status === 400 &&
        err.message === `Row 1: stars must be 1-5, got "${bad}".`,
    );
  }

  // Row numbers count data rows after the header is skipped.
  assert.throws(
    () => parseReviewCsv("stars,text\n5,ok\n6,too many"),
    (err: unknown) =>
      err instanceof CsvImportError && err.message === 'Row 2: stars must be 1-5, got "6".',
  );
});

test("parseReviewCsv: empty stars become null, header skipped, defaults applied", () => {
  const rows = parseReviewCsv(
    ' Stars ,text,author,date\n,No stars given\n"",Quoted empty stars,Asad,2026-11-02',
    { today: "2026-12-17" },
  );
  assert.deepEqual(rows, [
    { stars: null, text: "No stars given", author: "Imported", date: "2026-12-17" },
    { stars: null, text: "Quoted empty stars", author: "Asad", date: "2026-11-02" },
  ]);
});

test("parseReviewCsv: legacy single-cell rows and star-only rows", () => {
  const rows = parseReviewCsv("Loved the biryani\n5,\n,,\n\n4,Karachi,Rehan,2026-09-09", {
    today: "2026-12-17",
  });
  assert.deepEqual(rows, [
    { stars: null, text: "Loved the biryani", author: "Imported", date: "2026-12-17" },
    { stars: 5, text: "", author: "Imported", date: "2026-12-17" },
    { stars: 4, text: "Karachi", author: "Rehan", date: "2026-09-09" },
  ]);
});

test("parseReviewCsv: drops blank rows and caps review text at 2000 characters", () => {
  const long = "x".repeat(2100);
  const rows = parseReviewCsv(`\n\n5,ok\n,\n\n4,"${long}"\n\n`, { today: "2026-12-17" });
  assert.equal(rows.length, 2);
  assert.equal(rows[0].text, "ok");
  assert.equal(rows[1].stars, 4);
  assert.equal(rows[1].text.length, 2000);
  assert.equal(rows[1].text, long.slice(0, 2000));
});

test("parseReviewCsv: enforces the 500-row and 500 KB caps", () => {
  assert.equal(MAX_IMPORT_ROWS, 500);
  assert.equal(MAX_IMPORT_BYTES, 500 * 1024);

  const rows500 = Array.from(
    { length: MAX_IMPORT_ROWS },
    (_, i) => `5,Review number ${i + 1}`,
  ).join("\n");
  assert.equal(parseReviewCsv(rows500, { today: "2026-12-17" }).length, 500);
  // The header row does not count toward the data-row cap.
  assert.equal(parseReviewCsv(`stars,text\n${rows500}`, { today: "2026-12-17" }).length, 500);

  assert.throws(
    () => parseReviewCsv(`${rows500}\n5,One too many`),
    (err: unknown) =>
      err instanceof CsvImportError && err.message === "CSV has too many rows (max 500).",
  );

  const tooBig = `5,"${"a".repeat(MAX_IMPORT_BYTES)}"`;
  assert.throws(
    () => parseReviewCsv(tooBig),
    (err: unknown) =>
      err instanceof CsvImportError && err.message === "CSV is too large (max 500 KB).",
  );

  // Exactly at the byte cap is accepted (and long text is clipped to 2000 chars).
  const exact = `5,"${"a".repeat(MAX_IMPORT_BYTES - 4)}"`;
  assert.equal(new TextEncoder().encode(exact).length, MAX_IMPORT_BYTES);
  assert.equal(parseReviewCsv(exact, { today: "2026-12-17" }).length, 1);
});
