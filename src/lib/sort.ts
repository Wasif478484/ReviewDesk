import type { ReviewData } from "@/types/reviewdesk";

export type SortKey = "stars" | "text" | "author" | "date" | "source" | "priority" | "action";
export type SortDirection = "asc" | "desc" | null;
export type SortState = { key: SortKey; dir: "asc" | "desc" } | null;

const PRIORITY_RANK: Record<string, number> = {
  urgent: 0,
  normal: 1,
  low: 2,
};

const ACTION_RANK: Record<string, number> = {
  hold: 0,
  reply_needs_owner: 1,
  reply: 2,
  report: 3,
};

function compareRanked(
  aRank: number | undefined,
  bRank: number | undefined,
  dir: "asc" | "desc",
): number {
  const aMissing = aRank === undefined;
  const bMissing = bRank === undefined;
  if (aMissing && bMissing) return 0;
  if (aMissing) return 1;
  if (bMissing) return -1;
  return dir === "asc" ? aRank - bRank : bRank - aRank;
}

/** Sort reviews deterministically without mutating the input array. */
export function sortReviews(reviews: ReviewData[], sort: SortState): ReviewData[] {
  if (!sort) return reviews;
  const { key, dir } = sort;

  return [...reviews].sort((a, b) => {
    if (key === "stars") {
      const aNull = a.stars === null || a.stars === undefined;
      const bNull = b.stars === null || b.stars === undefined;
      if (aNull && bNull) return 0;
      if (aNull) return 1;
      if (bNull) return -1;
      return dir === "asc" ? a.stars! - b.stars! : b.stars! - a.stars!;
    }

    if (key === "priority") {
      return compareRanked(
        a.triage?.priority ? PRIORITY_RANK[a.triage.priority] : undefined,
        b.triage?.priority ? PRIORITY_RANK[b.triage.priority] : undefined,
        dir,
      );
    }

    if (key === "action") {
      return compareRanked(
        a.triage?.action ? ACTION_RANK[a.triage.action] : undefined,
        b.triage?.action ? ACTION_RANK[b.triage.action] : undefined,
        dir,
      );
    }

    const av = a[key] ?? "";
    const bv = b[key] ?? "";
    const cmp = String(av).localeCompare(String(bv));
    return dir === "asc" ? cmp : -cmp;
  });
}
