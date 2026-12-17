import { NextResponse } from "next/server";
import { db } from "@/lib/server/db";
import { verifyPassword, createSession } from "@/lib/server/auth";
import { ensureWorkspace } from "@/lib/server/workspace";

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 5;
const MAX_TRACKED_KEYS = 1000;

const attempts = new Map<string, { count: number; resetAt: number }>();

// shortcut: the rate limiter is in-memory per Node instance; multi-instance production should use Redis/Upstash.
function pruneAttempts(now: number) {
  for (const [key, entry] of attempts) {
    if (entry.resetAt <= now) attempts.delete(key);
  }
  while (attempts.size > MAX_TRACKED_KEYS) {
    const oldest = attempts.keys().next().value;
    if (oldest === undefined) break;
    attempts.delete(oldest);
  }
}

function blockedForSeconds(key: string, now: number): number | null {
  const entry = attempts.get(key);
  if (!entry) return null;
  if (entry.resetAt <= now) {
    attempts.delete(key);
    return null;
  }
  if (entry.count >= MAX_FAILED_ATTEMPTS) {
    return Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
  }
  return null;
}

function recordFailure(key: string, now: number) {
  const entry = attempts.get(key);
  if (!entry || entry.resetAt <= now) {
    attempts.set(key, { count: 1, resetAt: now + WINDOW_MS });
  } else {
    entry.count += 1;
  }
  if (attempts.size > MAX_TRACKED_KEYS) pruneAttempts(now);
}

function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  const first = forwarded?.split(",")[0]?.trim();
  if (first) return first;
  const realIp = req.headers.get("x-real-ip")?.trim();
  return realIp || "unknown";
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const email = String(body.email ?? "")
      .trim()
      .toLowerCase();
    const password = String(body.password ?? "");

    if (
      !email ||
      email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      !password ||
      password.length > 1024
    ) {
      return NextResponse.json({ error: "Enter a valid email and password." }, { status: 400 });
    }

    const now = Date.now();
    const ipKey = `ip:${clientIp(req)}`;
    const emailKey = `email:${email}`;
    const ipRetry = blockedForSeconds(ipKey, now);
    const emailRetry = blockedForSeconds(emailKey, now);
    const retryAfter = Math.max(ipRetry ?? 0, emailRetry ?? 0);
    if (retryAfter > 0) {
      return NextResponse.json(
        { error: "Too many sign-in attempts. Please wait a few minutes and try again." },
        { status: 429, headers: { "Retry-After": String(retryAfter) } },
      );
    }

    const user = await db.user.findUnique({ where: { email } });
    if (!user || !(await verifyPassword(password, user.passwordHash))) {
      recordFailure(ipKey, now);
      recordFailure(emailKey, now);
      return NextResponse.json({ error: "Email or password is incorrect." }, { status: 401 });
    }
    attempts.delete(emailKey);
    attempts.delete(ipKey);
    await ensureWorkspace(user.id);
    await createSession(user.id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("login failed:", err);
    return NextResponse.json({ error: "Could not sign in. Please try again." }, { status: 500 });
  }
}
