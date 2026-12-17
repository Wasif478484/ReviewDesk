/**
 * smoke.spec.ts, end-to-end smoke coverage for the ReviewDesk demo path.
 *
 * Each test seeds a fresh account through the real API (signup -> onboarding
 * -> logout -> login), analyzes the 15 seeded demo reviews with the mock
 * provider, then drives the dashboard in a real browser. Any browser console
 * error or uncaught page error fails the test.
 */

import {
  test,
  expect,
  request as playwrightRequest,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import fs from "node:fs/promises";

import { parseReviewCsv } from "../src/lib/csv-import";

const BASE_URL = "http://localhost:3000";
const PASSWORD = "E2eTestPass!123";

interface WorkspaceReview {
  id: string;
  stars: number | null;
  text: string;
  author: string;
  date: string;
  source: string;
  hasReply: boolean;
  triage: {
    id: string;
    action: string;
    priority: string;
    draftReply: string | null;
    reviewLanguage: string;
  } | null;
}

interface WorkspacePayload {
  user: { id: string; email: string; onboarded: boolean };
  business: { name: string } | null;
  reviews: WorkspaceReview[];
}

let browserErrors: string[] = [];

test.beforeEach(async ({ page }) => {
  browserErrors = [];
  page.on("pageerror", (err) => browserErrors.push(`pageerror: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") browserErrors.push(`console.error: ${msg.text()}`);
  });
});

test.afterEach(async () => {
  expect(browserErrors, "unexpected browser console/page errors").toEqual([]);
});

async function getWorkspace(context: BrowserContext): Promise<WorkspacePayload> {
  const res = await context.request.get("/api/workspace");
  expect(res.status(), await res.text()).toBe(200);
  return (await res.json()) as WorkspacePayload;
}

async function seedWorkspace(context: BrowserContext): Promise<WorkspacePayload> {
  const email = `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@reviewdesk.test`;
  const api = context.request;

  const signup = await api.post("/api/auth/signup", {
    data: { name: "E2E Owner", email, password: PASSWORD },
  });
  expect(signup.status(), await signup.text()).toBe(200);

  const onboarding = await api.post("/api/onboarding", {
    data: {
      business: {
        name: "E2E Biryani House",
        category: "restaurant",
        ownerName: "E2E Owner",
        signOff: "— E2E Owner",
        contactLine: "",
        allowedOffers: "none",
        description: "E2E test restaurant",
        platform: "Google",
        replyTone: "warm",
        replyLanguage: "auto",
        ownerLanguage: "English",
      },
    },
  });
  expect(onboarding.status(), await onboarding.text()).toBe(200);

  const logout = await api.post("/api/auth/logout");
  expect(logout.status()).toBe(200);

  const login = await api.post("/api/auth/login", { data: { email, password: PASSWORD } });
  expect(login.status(), await login.text()).toBe(200);

  const ws = await getWorkspace(context);
  expect(ws.user.onboarded).toBe(true);
  expect(ws.reviews).toHaveLength(15);

  const ids = ws.reviews.map((r) => r.id);
  const analyze = await api.post("/api/analyze", { data: { reviewIds: ids } });
  expect(analyze.status(), await analyze.text()).toBe(200);
  const analyzed = (await analyze.json()) as { analyzed: number; failed: number };
  expect(analyzed.analyzed + analyzed.failed).toBe(ids.length);

  if (analyzed.failed > 0 || analyzed.analyzed < ids.length) {
    // Retry only the reviews still untriaged (keeps us well under 12 req/min).
    const after = await getWorkspace(context);
    const remaining = after.reviews.filter((r) => !r.triage).map((r) => r.id);
    if (remaining.length > 0) {
      const retry = await api.post("/api/analyze", { data: { reviewIds: remaining.slice(0, 30) } });
      expect(retry.status(), await retry.text()).toBe(200);
    }
  }

  const finalWs = await getWorkspace(context);
  expect(finalWs.reviews.filter((r) => !r.triage)).toHaveLength(0);
  return finalWs;
}

async function openDashboard(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.getByRole("tab", { name: "Desk", exact: true })).toBeVisible();
  await expect(page.locator('aside[aria-label="Review inbox queue"]')).toBeVisible();
  await expect(page.getByText("Demo inbox", { exact: true })).toBeVisible();
}

test("signs in, loads mock workspace, works a Roman Urdu complaint, Copy & Mark Recorded + Undo", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: BASE_URL });
  const ws = await seedWorkspace(context);
  await openDashboard(page);

  const rail = page.locator('aside[aria-label="Review inbox queue"]');
  const cards = rail.locator(".rd-scroll").getByRole("listitem");
  await expect(cards).toHaveCount(15);

  // --- urgency order: holds first, before any reply/report, unreplied first per group ---
  const cardTexts = await cards.allTextContents();
  expect(cardTexts).toHaveLength(15);
  const orderedReviews = cardTexts.map((cardText) => {
    const match = ws.reviews.find((r) =>
      cardText.includes(r.text || "(no text, star rating only)"),
    );
    expect(
      match,
      `rail card did not match a workspace review: ${cardText.slice(0, 80)}`,
    ).toBeTruthy();
    return match!;
  });

  const holdText =
    "Khana khane ke baad meri tabiyat kharab hui, doctor ke paas jana para. Legal action loon ga.";
  const actions = orderedReviews.map((r) => r.triage?.action ?? "none");
  expect(actions.filter((a) => a === "hold").length).toBeGreaterThan(0);
  expect(orderedReviews[0].text).toBe(holdText);
  expect(orderedReviews[0].triage?.action).toBe("hold");

  const lastHoldIdx = actions.lastIndexOf("hold");
  const firstNonHoldIdx = actions.findIndex((a) => a !== "hold");
  expect(lastHoldIdx).toBeLessThan(firstNonHoldIdx === -1 ? actions.length : firstNonHoldIdx);
  const firstReplyJudgeIdx = actions.findIndex((a) => a === "reply" || a === "report");
  if (firstReplyJudgeIdx !== -1) expect(lastHoldIdx).toBeLessThan(firstReplyJudgeIdx);

  const seenReplied = new Set<string>();
  for (const r of orderedReviews) {
    const group = `${r.triage?.action ?? "none"}|${r.triage?.priority ?? "none"}`;
    if (r.hasReply) seenReplied.add(group);
    else
      expect(seenReplied.has(group), `unreplied review after replied in group ${group}`).toBe(
        false,
      );
  }

  // --- no clipping / horizontal overflow ---
  const layout = await page.evaluate(() => ({
    docScrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(layout.docScrollWidth).toBeLessThanOrEqual(layout.innerWidth + 1);

  const railScroll = await rail
    .locator(".rd-scroll")
    .evaluate((el) => ({ scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }));
  expect(railScroll.scrollWidth).toBeLessThanOrEqual(railScroll.clientWidth + 1);

  const railBox = await rail.boundingBox();
  expect(railBox).not.toBeNull();
  const cardCount = await cards.count();
  for (let i = 0; i < cardCount; i++) {
    const card = cards.nth(i);
    const box = await card.boundingBox();
    expect(box, `card ${i} has no bounding box`).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(railBox!.x - 1);
    expect(box!.x + box!.width).toBeLessThanOrEqual(railBox!.x + railBox!.width + 1);
    expect(await card.isVisible(), `card ${i} is not visible`).toBe(true);
  }

  // --- quick filter: Roman Urdu ---
  const romanPill = rail.getByRole("button", { name: "Roman Urdu", exact: true });
  await romanPill.click();
  await expect(romanPill).toHaveAttribute("aria-pressed", "true");

  const romanUrduReviews = ws.reviews.filter((r) =>
    (r.triage?.reviewLanguage ?? "").toLowerCase().includes("roman urdu"),
  );
  expect(romanUrduReviews.length).toBeGreaterThan(0);
  await expect(cards).toHaveCount(romanUrduReviews.length);
  for (const text of await cards.allTextContents()) {
    expect(
      romanUrduReviews.some((r) => text.includes(r.text)),
      `non-Roman-Urdu card leaked into filtered rail: ${text.slice(0, 80)}`,
    ).toBe(true);
  }

  const targetText = "Khana accha tha lekin service bahut slow thi.";
  expect(romanUrduReviews.some((r) => r.text === targetText)).toBe(true);
  const targetCard = cards.filter({ hasText: targetText });
  await expect(targetCard).toHaveCount(1);
  await targetCard.click();

  // --- detail panel, draft, tone switch ---
  const detail = page.locator("section.grid > div.space-y-4");
  await expect(detail).toHaveCount(1);
  await expect(detail.getByText(targetText, { exact: true })).toBeVisible();

  const draft = detail.getByRole("textbox", { name: "Edit draft reply" });
  await expect(draft).toBeVisible();
  const warmDraft = await draft.inputValue();
  expect(warmDraft.length).toBeGreaterThan(0);

  const toneGroup = detail.getByRole("group", { name: "Reply tone" });
  const warmButton = toneGroup.getByRole("button", { name: "Warm", exact: true });
  const formalButton = toneGroup.getByRole("button", { name: "Formal", exact: true });
  await expect(warmButton).toHaveAttribute("aria-pressed", "true");
  await formalButton.click();
  await expect(formalButton).toHaveAttribute("aria-pressed", "true");
  await expect(warmButton).toHaveAttribute("aria-pressed", "false");
  await expect(draft).not.toHaveValue(warmDraft);
  await expect(page.getByText('Re-analyzed with "formal" tone.', { exact: false })).toBeVisible();

  const formalDraft = await draft.inputValue();
  expect(formalDraft).not.toBe(warmDraft);
  expect(formalDraft.length).toBeGreaterThan(0);
  await expect(detail.locator(".alert-error")).toHaveCount(0);

  // --- edit draft ---
  const editedDraft = `${formalDraft} — edited by E2E`;
  await draft.fill(editedDraft);
  await expect(draft).toHaveValue(editedDraft);

  // --- Copy & Mark Recorded ---
  const recordButton = detail.getByRole("button", { name: "Copy & Mark Recorded", exact: true });
  await expect(recordButton).toBeVisible();
  await recordButton.click();

  const toast = page.locator('[role="status"][aria-label="Reply recorded"]');
  await expect(toast).toBeVisible();
  await expect(toast).toContainText("Reply copied and recorded in your workspace.");
  await expect(detail.getByText("Recorded in your workspace", { exact: true })).toBeVisible();
  await expect(detail.getByText("Sent via Google API")).toHaveCount(0);
  const detailText = (await detail.innerText()).toLowerCase();
  expect(detailText).not.toContain("posted");
  expect(detailText).not.toContain("sent via google");

  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toContain("edited by E2E");

  // --- Undo from the toast (not the detail panel's own Undo) ---
  await toast.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(toast).toBeHidden();
  await expect(toast).toHaveCount(0);
  await expect(recordButton).toBeVisible();
  await expect(detail.getByText("Recorded in your workspace", { exact: true })).toHaveCount(0);
  await expect
    .poll(async () => {
      const current = await getWorkspace(context);
      return current.reviews.find((r) => r.text === targetText)?.hasReply;
    })
    .toBe(false);

  // --- health endpoint: public summary vs authenticated details ---
  const anon = await playwrightRequest.newContext({ baseURL: BASE_URL });
  try {
    const anonRes = await anon.get("/api/health");
    expect(anonRes.status()).toBe(200);
    const anonBody = (await anonRes.json()) as Record<string, unknown>;
    expect(Object.keys(anonBody).sort()).toEqual(["ok", "service", "timestamp"]);
    expect(anonBody.service).toBe("reviewdesk");
    expect(anonBody.checks).toBeUndefined();
  } finally {
    await anon.dispose();
  }
  const authHealth = await context.request.get("/api/health");
  expect(authHealth.status()).toBe(200);
  const authBody = (await authHealth.json()) as { checks?: { name: string }[] };
  expect(Array.isArray(authBody.checks)).toBe(true);
  expect(authBody.checks!.map((c) => c.name)).toContain("database");
});

test("exports reviews CSV that round-trips cleanly", async ({ page, context }) => {
  await seedWorkspace(context);
  await openDashboard(page);

  const rail = page.locator('aside[aria-label="Review inbox queue"]');
  await expect(rail.locator(".rd-scroll").getByRole("listitem")).toHaveCount(15);

  const downloadPromise = page.waitForEvent("download");
  await rail.getByRole("button", { name: "Export reviews CSV", exact: true }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^reviewdesk-reviews-.*\.csv$/);

  const filePath = await download.path();
  expect(filePath).toBeTruthy();
  const csv = await fs.readFile(filePath!, "utf8");
  expect(csv.split("\n")[0]).toBe("stars,text,author,date,source");

  // Parsed export matches the workspace payload row for row.
  const parsed = parseReviewCsv(csv);
  const ws = await getWorkspace(context);
  expect(parsed).toHaveLength(ws.reviews.length);
  for (let i = 0; i < parsed.length; i++) {
    expect(parsed[i]).toEqual({
      stars: ws.reviews[i].stars,
      text: ws.reviews[i].text,
      author: ws.reviews[i].author,
      date: ws.reviews[i].date,
    });
  }

  // Server-side import of the exported CSV plus one tricky RFC-4180 row.
  const trickyText = 'Comma, quote " and\nnewline — کھانا';
  const newRow = '5,"Comma, quote "" and\nnewline — کھانا","E2E Author","2026-12-01"';
  const appendedCsv = `${csv}\n${newRow}`;

  // The untouched export is rejected by duplicate screening (every demo text exists).
  const dup = await context.request.post("/api/reviews", { data: { csv, source: "imported" } });
  expect(dup.status()).toBe(400);
  expect((await dup.json()).error).toContain("No new reviews found");

  const importRes = await context.request.post("/api/reviews", {
    data: { csv: appendedCsv, source: "imported" },
  });
  expect(importRes.status(), await importRes.text()).toBe(200);
  expect(await importRes.json()).toEqual({ ok: true, imported: 1 });

  const after = await getWorkspace(context);
  expect(after.reviews).toHaveLength(ws.reviews.length + 1);
  const imported = after.reviews.find((r) => r.author === "E2E Author");
  expect(imported, "imported review not found in workspace").toBeTruthy();
  expect(imported!.stars).toBe(5);
  expect(imported!.text).toBe(trickyText);
  expect(imported!.author).toBe("E2E Author");
  expect(imported!.date).toBe("2026-12-01");
  expect(imported!.source).toBe("imported");
});
