import { NextResponse } from "next/server";
import { db } from "@/lib/server/db";
import { requireUserId } from "@/lib/server/auth";
import { CsvImportError, parseReviewCsv } from "@/lib/csv-import";

/**
 * POST /api/reviews, import reviews from pasted CSV (stars,text[,author,date]).
 * Duplicate texts in the inbox are skipped so re-pastes stay clean.
 */
export async function POST(req: Request) {
  try {
    const userId = await requireUserId();
    const body = await req.json();
    const csv = String(body.csv ?? "");
    if (!csv.trim()) return NextResponse.json({ error: "Paste CSV text first." }, { status: 400 });
    const requestedSource = String(body.source ?? "imported")
      .trim()
      .toLowerCase();
    const allowedSources = ["demo", "google", "yelp", "facebook", "tripadvisor", "imported"];
    const source = allowedSources.includes(requestedSource) ? requestedSource : "imported";

    const parsed = parseReviewCsv(csv);
    const existing = await db.review.findMany({ where: { userId }, select: { text: true } });
    const seen = new Set(existing.map((r) => r.text.trim().toLowerCase()));

    const rows: { stars: number | null; text: string; author: string; date: string }[] = [];
    for (const row of parsed) {
      const key = row.text.trim().toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push(row);
    }
    if (!rows.length) {
      return NextResponse.json(
        { error: 'No new reviews found in that CSV (expected rows like: 5,"Great food").' },
        { status: 400 },
      );
    }
    const owner = await db.user.findUnique({
      where: { id: userId },
      select: { organizationId: true },
    });
    const res = await db.review.createMany({
      data: rows.map((r) => ({
        userId,
        organizationId: owner?.organizationId ?? null,
        source,
        stars: r.stars,
        text: r.text,
        author: r.author,
        date: r.date,
      })),
    });
    return NextResponse.json({ ok: true, imported: res.count });
  } catch (err) {
    if (err instanceof CsvImportError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    const status = (err as { status?: number }).status ?? 500;
    if (status === 401) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
    console.error("import failed:", err);
    return NextResponse.json({ error: "Could not import reviews." }, { status: 500 });
  }
}
