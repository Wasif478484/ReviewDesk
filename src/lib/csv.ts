import type { ReviewData } from "@/types/reviewdesk";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

/**
 * Escape a single CSV cell per RFC-4180 and neutralize spreadsheet formula
 * injection by prefixing leading =, +, -, @, tab, or CR with a single quote.
 */
export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let text = String(value);
  if (text === "") return "";
  if (FORMULA_PREFIX.test(text)) {
    text = `'${text}`;
  }
  return `"${text.replace(/"/g, '""')}"`;
}

/** Build an RFC-4180 CSV export of workspace reviews. */
export function buildReviewsCsv(reviews: ReviewData[]): string {
  const header = "stars,text,author,date,source";
  const rows = reviews.map((r) =>
    [r.stars, r.text, r.author, r.date, r.source].map(escapeCsvCell).join(","),
  );
  return [header, ...rows].join("\n");
}

/** Build an RFC-4180 CSV export of triaged reviews. */
export function buildTriageCsv(reviews: ReviewData[]): string {
  const header =
    "review_id,author,date,text,action,sentiment,flags,reason,review_language,language_used";
  const rows = reviews
    .filter((r) => r.triage != null)
    .map((r) => {
      const t = r.triage!;
      return [
        r.id,
        r.author,
        r.date,
        r.text,
        t.action,
        t.sentiment,
        (t.flags ?? []).join(";"),
        t.reason,
        t.reviewLanguage,
        t.languageUsed,
      ]
        .map(escapeCsvCell)
        .join(",");
    });
  return [header, ...rows].join("\n");
}
