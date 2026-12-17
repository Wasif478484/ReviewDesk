import crypto from "crypto";
import { NextResponse } from "next/server";
import { db } from "@/lib/server/db";
import { currentUserId } from "@/lib/server/auth";
import {
  googleClientId,
  googleOAuthConfigured,
  healthCheckToken,
  isProduction,
  mailConfigured,
  provider,
  smtpHost,
} from "@/lib/server/env";

function tokenMatches(provided: string | null, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = crypto.createHash("sha256").update(provided).digest();
  const b = crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

/**
 * GET /api/health, liveness and readiness for the platform.
 * Reports database reachability and which model provider is configured.
 * Never leaks credentials: only the provider name and a boolean.
 * Details are gated behind HEALTH_CHECK_TOKEN or a signed-in session.
 */
export async function GET(req: Request) {
  const checks: { name: string; ok: boolean; detail: string }[] = [];

  // Database
  const started = Date.now();
  try {
    await db.$queryRaw`SELECT 1`;
    checks.push({
      name: "database",
      ok: true,
      detail: `reachable in ${Date.now() - started}ms`,
    });
  } catch (err) {
    console.error(
      "[health] database check failed:",
      err instanceof Error ? err.message : "unknown error",
    );
    checks.push({
      name: "database",
      ok: false,
      detail: err instanceof Error ? err.message.slice(0, 120) : "unreachable",
    });
  }

  // Model provider
  const active = provider();
  checks.push({
    name: "model_provider",
    ok: true,
    detail:
      active === "mock"
        ? "mock (offline canned responses)"
        : "z.ai SDK (live calls cost money)",
  });

  // Optional integrations
  checks.push({
    name: "google_oauth",
    ok: googleOAuthConfigured(),
    detail: googleClientId() ? "configured" : "not configured",
  });
  checks.push({
    name: "smtp",
    ok: mailConfigured(),
    detail: smtpHost()
      ? "configured"
      : isProduction()
        ? "not configured"
        : "not configured (dev links shown)",
  });

  const ok = checks.every((c) => c.ok || c.name === "google_oauth" || c.name === "smtp");
  const timestamp = new Date().toISOString();
  const expectedToken = healthCheckToken();
  const detailed =
    (expectedToken !== "" && tokenMatches(req.headers.get("x-health-token"), expectedToken)) ||
    Boolean(await currentUserId());
  if (detailed) {
    return NextResponse.json(
      { ok, service: "reviewdesk", version: 2, checks, timestamp },
      { status: ok ? 200 : 503 },
    );
  }
  return NextResponse.json(
    { ok, service: "reviewdesk", timestamp },
    { status: ok ? 200 : 503 },
  );
}
