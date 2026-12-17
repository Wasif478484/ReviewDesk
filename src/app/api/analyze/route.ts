import { NextResponse } from "next/server";
import { requireUserId } from "@/lib/server/auth";
import { triageReview } from "@/lib/server/workspace";
import { mapWithConcurrency } from "@/lib/concurrency";
import { TONES, clean, type Tone } from "@/lib/engine/prompts";

const ANALYZE_CONCURRENCY = 4;
const MAX_BATCH_SIZE = 30;
const RATE_LIMIT_MAX = 12;
const RATE_LIMIT_WINDOW_MS = 60_000;

// In-memory sliding window per Node instance; back with Redis/Upstash in
// multi-instance production deploys so limits apply globally across workers.
const rateBuckets = new Map<string, number[]>();

function checkRateLimit(userId: string): { allowed: true } | { allowed: false; retryAfter: number } {
  const now = Date.now();
  const cutoff = now - RATE_LIMIT_WINDOW_MS;

  if (rateBuckets.size > 1000) {
    for (const [key, timestamps] of rateBuckets) {
      if (!timestamps.length || timestamps[timestamps.length - 1] <= cutoff) {
        rateBuckets.delete(key);
      }
    }
  }

  const recent = (rateBuckets.get(userId) ?? []).filter((t) => t > cutoff);
  if (recent.length >= RATE_LIMIT_MAX) {
    rateBuckets.set(userId, recent);
    const retryAfter = Math.max(1, Math.ceil((recent[0] + RATE_LIMIT_WINDOW_MS - now) / 1000));
    return { allowed: false, retryAfter };
  }

  recent.push(now);
  rateBuckets.set(userId, recent);
  return { allowed: true };
}

function parseLanguageOption(
  value: unknown,
  field: string,
): { ok: true; value: string | undefined } | { ok: false; error: string } {
  if (value === undefined) return { ok: true, value: undefined };
  if (typeof value !== "string") return { ok: false, error: `${field} must be a string.` };
  const sanitized = clean(value).trim();
  if (!sanitized || sanitized.length > 40) {
    return { ok: false, error: `${field} must be 1 to 40 characters.` };
  }
  return { ok: true, value: sanitized };
}

/**
 * POST /api/analyze, run the frozen triage prompt over one review or a
 * batch. Body: { reviewId } or { reviewIds: [...] }, optional overrides
 * { tone, language, ownerLanguage }.
 */
export async function POST(req: Request) {
  try {
    const userId = await requireUserId();

    const rate = checkRateLimit(userId);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Too many analysis requests. Please wait a moment and try again." },
        { status: 429, headers: { "Retry-After": String(rate.retryAfter) } },
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
    }
    if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
      return NextResponse.json({ error: "Request body must be a JSON object." }, { status: 400 });
    }

    const body = rawBody as Record<string, unknown>;
    let rawIds: unknown[];
    if (body.reviewIds !== undefined) {
      if (!Array.isArray(body.reviewIds)) {
        return NextResponse.json({ error: "reviewIds must be an array." }, { status: 400 });
      }
      rawIds = body.reviewIds;
    } else if (body.reviewId !== undefined) {
      if (typeof body.reviewId !== "string") {
        return NextResponse.json({ error: "reviewId must be a string." }, { status: 400 });
      }
      rawIds = [body.reviewId];
    } else {
      rawIds = [];
    }

    const ids: string[] = [];
    for (const item of rawIds) {
      if (typeof item !== "string" || !item.trim()) {
        return NextResponse.json(
          { error: "Review IDs must be non-empty strings." },
          { status: 400 },
        );
      }
      ids.push(item.trim());
    }

    if (!ids.length) return NextResponse.json({ error: "No reviews to analyze." }, { status: 400 });
    if (ids.length > MAX_BATCH_SIZE) {
      return NextResponse.json(
        { error: `Batch is capped at ${MAX_BATCH_SIZE} reviews.` },
        { status: 400 },
      );
    }

    let tone: Tone | undefined;
    if (body.tone !== undefined) {
      if (typeof body.tone !== "string" || !(TONES as readonly string[]).includes(body.tone)) {
        return NextResponse.json(
          { error: `tone must be one of ${TONES.join(", ")}.` },
          { status: 400 },
        );
      }
      tone = body.tone as Tone;
    }

    const langResult = parseLanguageOption(body.language, "language");
    if (!langResult.ok) {
      return NextResponse.json({ error: langResult.error }, { status: 400 });
    }

    const ownerLangResult = parseLanguageOption(body.ownerLanguage, "ownerLanguage");
    if (!ownerLangResult.ok) {
      return NextResponse.json({ error: ownerLangResult.error }, { status: 400 });
    }

    const opts = {
      tone,
      language: langResult.value,
      ownerLanguage: ownerLangResult.value,
    };

    const results = await mapWithConcurrency(
      ids,
      ANALYZE_CONCURRENCY,
      async (id): Promise<{ reviewId: string; ok: boolean; action?: string; error?: string }> => {
        try {
          const result = await triageReview(userId, id, opts);
          return { reviewId: id, ok: true, action: result.action };
        } catch (err) {
          console.error(`triage failed for ${id}:`, err);
          return {
            reviewId: id,
            ok: false,
            error: "Could not analyze this review.",
          };
        }
      },
    );

    const failed = results.filter((r) => !r.ok).length;
    return NextResponse.json({
      ok: failed === 0,
      analyzed: results.length - failed,
      failed,
      results,
    });
  } catch (err) {
    const status = (err as { status?: number }).status ?? 500;
    if (status === 401) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
    console.error("analyze failed:", err);
    return NextResponse.json({ error: "Analysis failed. Please try again." }, { status: 500 });
  }
}
