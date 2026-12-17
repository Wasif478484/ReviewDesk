"use client";

/**
 * Dashboard.tsx, the owner's desk after onboarding: slim KPI bar,
 * workspace tabs (Desk / Autopilot / Ledger / Settings), and Queue | Full table
 * view toggle composing InboxRail, ReviewDetail, and SortableTable.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { LayoutList, Table2 } from "lucide-react";
import { TONES, type Tone } from "@/lib/engine/prompts";
import { buildReviewsCsv, buildTriageCsv } from "@/lib/csv";
import { sortReviews } from "@/lib/sort";
import { LogoMark } from "@/components/shared/bits";
import SortableTable from "@/components/shared/SortableTable";
import AutopilotTab from "@/components/dashboard/AutopilotTab";
import DeskStatsBar from "@/components/dashboard/DeskStatsBar";
import { formatReplyForCopy } from "@/components/dashboard/DraftEditor";
import InboxRail, { QUICK_FILTERS, type InboxFilter } from "@/components/dashboard/InboxRail";
import LedgerTab from "@/components/dashboard/LedgerTab";
import ReviewDetail from "@/components/dashboard/ReviewDetail";
import SettingsTab from "@/components/dashboard/SettingsTab";
import type { ReviewData, WorkspaceData } from "@/types/reviewdesk";

type Tab = "desk" | "autopilot" | "ledger" | "settings";
type DeskView = "queue" | "table";

/** Review sources the desk can hold. Google is the live connection; the rest
 *  are import channels, so each one is a normal API-backed source, not a
 *  scraper. */
const SOURCES = ["demo", "google", "yelp", "facebook", "tripadvisor", "imported"] as const;

interface DashboardProps {
  initial: WorkspaceData;
  initialGoogleStatus?: string;
  initialGoogleMessage?: string;
  onSignOut: () => void;
}

function normalizeTone(raw?: string | null): Tone {
  if (raw && (TONES as readonly string[]).includes(raw)) return raw as Tone;
  return "warm";
}

function triggerCsvDownload(csvContent: string, filename: string) {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function Dashboard({
  initial,
  initialGoogleStatus,
  initialGoogleMessage,
  onSignOut,
}: DashboardProps) {
  const [ws, setWs] = useState<WorkspaceData>(initial);
  const [tab, setTab] = useState<Tab>("desk");
  const [deskView, setDeskView] = useState<DeskView>("queue");
  const [selectedId, setSelectedId] = useState<string | null>(
    initial.reviews.find((r) => !r.hasReply)?.id ?? initial.reviews[0]?.id ?? null,
  );
  const [busyReview, setBusyReview] = useState<string | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [note, setNote] = useState("");
  const [draftEdit, setDraftEdit] = useState("");
  const [filter, setFilter] = useState<InboxFilter>("all");
  const [sourceFilter, setSourceFilter] = useState<string>("all");
  const [tone, setTone] = useState<Tone>(() => normalizeTone(initial.business?.replyTone));
  const [draftHistory, setDraftHistory] = useState<Record<string, string[]>>({});
  const [searchQuery, setSearchQuery] = useState("");
  const [undoTarget, setUndoTarget] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const res = await fetch("/api/workspace");
    if (res.ok) setWs(await res.json());
  }, []);

  const selected = useMemo(
    () => ws.reviews.find((r) => r.id === selectedId) ?? null,
    [ws.reviews, selectedId],
  );

  // Sync draft editor when the selected review or its AI draft changes.
  useEffect(() => {
    setDraftEdit(selected?.triage?.draftReply ?? "");
  }, [selected?.id, selected?.triage?.draftReply]);

  const snapshotDraft = useCallback((reviewId: string, version: string) => {
    const trimmed = version.trim();
    if (!trimmed) return;
    setDraftHistory((prev) => {
      const cur = prev[reviewId] ?? [];
      if (cur[cur.length - 1] === version) return prev;
      return { ...prev, [reviewId]: [...cur, version].slice(-5) };
    });
  }, []);

  const revertDraft = useCallback((version: string) => {
    setDraftEdit(version);
    setNote("Reverted to earlier draft version.");
  }, []);

  const copyText = useCallback((text: string, message = "Copied to clipboard.") => {
    if (text) {
      void navigator.clipboard?.writeText(text).catch(() => {});
    }
    setNote(message);
  }, []);

  const analyze = useCallback(
    async (ids: string[]) => {
      if (!ids.length) return;
      setBatchBusy(true);
      setNote("");
      try {
        const res = await fetch("/api/analyze", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reviewIds: ids }),
        });
        const data = await res.json();
        if (!res.ok) {
          setNote(data.error ?? "Analysis failed.");
          return;
        }
        setNote(
          data.failed
            ? `Analyzed ${data.analyzed}; ${data.failed} could not be processed.`
            : `Analyzed ${data.analyzed} review${data.analyzed === 1 ? "" : "s"}.`,
        );
        await refresh();
      } finally {
        setBatchBusy(false);
      }
    },
    [refresh],
  );

  const analyzeOne = useCallback(
    async (review: ReviewData) => {
      setBusyReview(review.id);
      try {
        await analyze([review.id]);
      } finally {
        setBusyReview(null);
      }
    },
    [analyze],
  );

  const act = useCallback(
    async (body: Record<string, unknown>, fallbackOkNote: string): Promise<boolean> => {
      setNote("");
      const res = await fetch("/api/reviews/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      setNote(
        res.ok
          ? (data.message ?? fallbackOkNote)
          : (data.message ?? data.error ?? "Action failed."),
      );
      await refresh();
      return res.ok;
    },
    [refresh],
  );

  const recordReview = useCallback(
    async (body: Record<string, unknown>, reviewId: string | null | undefined) => {
      setUndoTarget(null);
      const ok = await act(body, "Recorded in your workspace.");
      if (ok && reviewId) setUndoTarget(reviewId);
    },
    [act],
  );

  const undoReview = useCallback(
    async (reviewId: string) => {
      setUndoTarget((cur) => (cur === reviewId ? null : cur));
      await act({ type: "undo", reviewId }, "Reply undone; the review is back in the desk.");
    },
    [act],
  );

  // Auto-dismiss the undo toast after 10 seconds; cleanup on change/unmount.
  useEffect(() => {
    if (!undoTarget) return;
    const timer = window.setTimeout(() => setUndoTarget(null), 10_000);
    return () => window.clearTimeout(timer);
  }, [undoTarget]);

  // Keyboard shortcuts on Desk tab: A=analyze, R=record, C=copy draft, D=dismiss, V=revert
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (tab !== "desk") return;
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (!selected) return;
      const key = e.key.toLowerCase();
      if (key === "a") {
        e.preventDefault();
        void analyzeOne(selected);
      } else if (key === "r" && selected.triage && !selected.hasReply) {
        e.preventDefault();
        const formatted = formatReplyForCopy(
          draftEdit || selected.triage.draftReply || "",
          ws.business,
        );
        if (formatted) {
          void navigator.clipboard?.writeText(formatted).catch(() => {});
        }
        void recordReview(
          { type: "record", triageId: selected.triage.id, draft: draftEdit },
          selected.id,
        );
      } else if (key === "c" && selected.triage) {
        e.preventDefault();
        copyText(draftEdit || selected.triage.draftReply || "", "Draft copied to clipboard.");
      } else if (key === "d" && selected.triage && !selected.hasReply) {
        e.preventDefault();
        void act({ type: "dismiss", triageId: selected.triage.id }, "Draft dismissed.");
      } else if (key === "v" && selected.triage && !selected.hasReply) {
        e.preventDefault();
        const hist = draftHistory[selected.id] ?? [];
        if (hist.length) revertDraft(hist[hist.length - 1]);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    tab,
    selected,
    draftEdit,
    draftHistory,
    analyzeOne,
    act,
    recordReview,
    copyText,
    revertDraft,
    ws.business,
  ]);

  const visible = useMemo(() => {
    const filtered = ws.reviews
      .filter((r) => {
        if (filter === "pending") return !r.hasReply;
        if (filter === "replied") return r.hasReply;
        if (filter === "hold") return r.triage?.action === "hold";
        if (filter === "check_facts") return r.triage?.action === "reply_needs_owner";
        if (filter === "low_unreplied")
          return !r.hasReply && typeof r.stars === "number" && r.stars <= 2;
        if (filter === "roman_urdu")
          return (r.triage?.reviewLanguage ?? "").toLowerCase().includes("roman urdu");
        return true;
      })
      .filter((r) => {
        if (sourceFilter !== "all" && r.source !== sourceFilter) return false;
        if (!searchQuery) return true;
        const q = searchQuery.toLowerCase();
        return (
          (r.text ?? "").toLowerCase().includes(q) ||
          (r.author ?? "").toLowerCase().includes(q) ||
          (r.stars ?? 0).toString().includes(q)
        );
      });
    // Demo contract: holds first, then urgency, then unreplied before replied.
    const unrepliedFirst = [
      ...filtered.filter((r) => !r.hasReply),
      ...filtered.filter((r) => r.hasReply),
    ];
    const byPriority = sortReviews(unrepliedFirst, { key: "priority", dir: "asc" });
    return sortReviews(byPriority, { key: "action", dir: "asc" });
  }, [ws.reviews, filter, sourceFilter, searchQuery]);

  const pendingIds = useMemo(
    () => ws.reviews.filter((r) => !r.hasReply && !r.triage).map((r) => r.id),
    [ws.reviews],
  );

  async function importCsv(csvContent: string, source: string): Promise<boolean> {
    setNote("");
    const res = await fetch("/api/reviews", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ csv: csvContent, source }),
    });
    const data = await res.json();
    setNote(
      res.ok
        ? `Imported ${data.imported} review${data.imported === 1 ? "" : "s"} from ${source}.`
        : (data.error ?? "Import failed."),
    );
    if (res.ok) {
      await refresh();
      return true;
    }
    return false;
  }

  function exportCsv() {
    setNote("");
    const csvContent = buildReviewsCsv(ws.reviews);
    triggerCsvDownload(csvContent, `reviewdesk-reviews-${new Date().toISOString().slice(0, 10)}.csv`);
    setNote(`Exported ${ws.reviews.length} review${ws.reviews.length === 1 ? "" : "s"} to CSV.`);
  }

  function exportTriageCsv() {
    setNote("");
    const triagedCount = ws.reviews.filter((r) => r.triage != null).length;
    const csvContent = buildTriageCsv(ws.reviews);
    triggerCsvDownload(csvContent, `reviewdesk-triage-${new Date().toISOString().slice(0, 10)}.csv`);
    setNote(
      `Exported triage results for ${triagedCount} review${triagedCount === 1 ? "" : "s"} to CSV.`,
    );
  }

  async function bulkRecord(triageIds: string[], drafts: string[]) {
    setNote("");
    let ok = 0;
    let failed = 0;
    for (let i = 0; i < triageIds.length; i++) {
      const res = await fetch("/api/reviews/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "record", triageId: triageIds[i], draft: drafts[i] }),
      });
      if (res.ok) ok++;
      else failed++;
    }
    setNote(`Recorded ${ok} review${ok === 1 ? "" : "s"}${failed ? `; ${failed} failed` : ""}.`);
    await refresh();
  }

  async function bulkDismiss(triageIds: string[]) {
    setNote("");
    let ok = 0;
    let failed = 0;
    for (const id of triageIds) {
      const res = await fetch("/api/reviews/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "dismiss", triageId: id }),
      });
      if (res.ok) ok++;
      else failed++;
    }
    setNote(`Dismissed ${ok} review${ok === 1 ? "" : "s"}${failed ? `; ${failed} failed` : ""}.`);
    await refresh();
  }

  function bulkCopyDrafts(items: { id: string; draft: string }[]) {
    const text = items.map(({ id, draft }) => `Review ${id}:\n${draft}\n`).join("\n---\n");
    copyText(text, `Copied ${items.length} draft${items.length === 1 ? "" : "s"} to clipboard.`);
  }

  async function reanalyzeWithTone(review: ReviewData, newTone: Tone) {
    setNote("");
    setTone(newTone);
    setBusyReview(review.id);
    try {
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reviewId: review.id, tone: newTone }),
      });
      const data = await res.json();
      if (!res.ok) {
        setNote(data.error ?? "Re-analysis failed.");
        return;
      }
      if (draftEdit.trim()) {
        snapshotDraft(review.id, draftEdit);
      }
      await refresh();
      setNote(`Re-analyzed with "${newTone}" tone.`);
    } finally {
      setBusyReview(null);
    }
  }

  async function fetchGoogle() {
    setNote("");
    const res = await fetch("/api/reviews/fetch-google", { method: "POST" });
    const data = await res.json();
    setNote(
      res.ok ? (data.message ?? `Imported ${data.imported} review(s) from Google.`) : data.error,
    );
    if (res.ok) await refresh();
  }

  async function resendVerification() {
    setNote("");
    const res = await fetch("/api/auth/resend-verification", { method: "POST" });
    const data = await res.json();
    setNote(res.ok ? `${data.message}${data.devLink ? ` Link: ${data.devLink}` : ""}` : data.error);
  }

  const cred = ws.credential;
  const activeQuickFilter = QUICK_FILTERS.find((q) => q.value === filter)?.label ?? null;

  const googleNote =
    initialGoogleStatus === "connected"
      ? "Google connected. Pick your location in Settings to start fetching real reviews."
      : initialGoogleStatus === "unconfigured"
        ? "Google sign-in is not configured on this deployment yet. The admin needs to set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET."
        : initialGoogleStatus === "error"
          ? `Google connection failed: ${initialGoogleMessage ?? "unknown error"}`
          : null;

  return (
    <div className="min-h-screen bg-base-200/40">
      {/* Top bar */}
      <header className="sticky top-0 z-40 border-b border-base-300 bg-base-100">
        <div className="mx-auto flex h-16 max-w-[1280px] items-center justify-between gap-4 px-6">
          <div className="flex items-center gap-2.5">
            <LogoMark size={26} />
            <div>
              <div className="rd-display text-base leading-tight">ReviewDesk</div>
              <div className="rd-mono leading-tight">{ws.business?.name ?? "Your workspace"}</div>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span
              className={`badge badge-soft font-mono ${cred?.status === "connected" ? "badge-success" : "badge-ghost"}`}
              title={cred ? cred.statusMessage : "Demo mode: nothing is sent to Google"}
            >
              {cred?.status === "connected" ? "Google connected" : "Demo inbox"}
            </span>
            <button
              type="button"
              onClick={async () => {
                await fetch("/api/auth/logout", { method: "POST" });
                onSignOut();
              }}
              className="btn btn-ghost btn-sm rd-mono"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1280px] px-6 py-5">
        <DeskStatsBar stats={ws.stats} analytics={ws.analytics} reviews={ws.reviews} />

        {/* Navigation tabs + Desk view switcher */}
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div className="tabs tabs-box w-fit" role="tablist" aria-label="Workspace sections">
            {(
              [
                ["desk", "Desk"],
                ["autopilot", "Autopilot"],
                ["ledger", "Ledger"],
                ["settings", "Settings"],
              ] as const
            ).map(([v, label]) => (
              <button
                key={v}
                type="button"
                role="tab"
                aria-selected={tab === v}
                className={`tab ${tab === v ? "tab-active" : ""}`}
                onClick={() => setTab(v)}
              >
                {label}
                {v === "autopilot" &&
                ws.reviews.some((r) => r.triage?.lane === "auto" && r.triage?.status === "pending")
                  ? " ●"
                  : ""}
              </button>
            ))}
          </div>

          {tab === "desk" && (
            <div className="flex items-center gap-2">
              {deskView === "table" && selected && (
                <button
                  type="button"
                  className="btn btn-outline btn-sm rd-mono"
                  onClick={() => setDeskView("queue")}
                >
                  Open selected in Queue
                </button>
              )}
              <div className="rd-tabs" role="group" aria-label="Desk view mode">
                <button
                  type="button"
                  aria-pressed={deskView === "queue"}
                  onClick={() => setDeskView("queue")}
                  className={`rd-tab inline-flex items-center gap-1.5 ${
                    deskView === "queue" ? "rd-tab-active" : ""
                  }`}
                >
                  <LayoutList className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Queue</span>
                </button>
                <button
                  type="button"
                  aria-pressed={deskView === "table"}
                  onClick={() => setDeskView("table")}
                  className={`rd-tab inline-flex items-center gap-1.5 ${
                    deskView === "table" ? "rd-tab-active" : ""
                  }`}
                >
                  <Table2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Full table</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {note && (
          <div className="alert alert-success mb-5" role="status">
            <span className="text-sm">{note}</span>
          </div>
        )}

        {googleNote && (
          <div
            className={`alert mb-5 ${initialGoogleStatus === "connected" ? "alert-success" : "alert-warning"}`}
            role="status"
          >
            <span className="text-sm">{googleNote}</span>
          </div>
        )}

        {!ws.user.emailVerified && (
          <div className="alert alert-warning mb-5" role="status">
            <span className="text-sm">
              <strong>Verify your email</strong>. {ws.user.email} is not verified yet. Verification
              keeps your account recoverable.
            </span>
            <button type="button" className="btn btn-outline btn-sm" onClick={resendVerification}>
              Resend verification link
            </button>
          </div>
        )}

        <div key={tab} className="rd-enter">
          {tab === "desk" && deskView === "queue" && (
            <section className="grid gap-6 lg:grid-cols-[380px_1fr]">
              <InboxRail
                reviews={visible}
                selectedId={selectedId}
                onSelect={(id) => setSelectedId(id)}
                filter={filter}
                onFilterChange={setFilter}
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                sourceFilter={sourceFilter}
                onSourceFilterChange={setSourceFilter}
                sources={SOURCES}
                pendingCount={pendingIds.length}
                batchBusy={batchBusy}
                onAnalyzeAll={() => void analyze(pendingIds)}
                googleConnected={cred?.status === "connected"}
                onFetchGoogle={() => void fetchGoogle()}
                onImportCsv={importCsv}
                onExportReviewsCsv={exportCsv}
                onExportTriageCsv={exportTriageCsv}
              />

              <ReviewDetail
                review={selected}
                business={ws.business}
                busyReview={busyReview === selected?.id}
                draftEdit={draftEdit}
                onDraftChange={setDraftEdit}
                draftHistory={selected ? (draftHistory[selected.id] ?? []) : []}
                onSnapshotHistory={(version) => selected && snapshotDraft(selected.id, version)}
                onRevertDraft={revertDraft}
                tone={tone}
                onAnalyzeOne={(r) => void analyzeOne(r)}
                onReanalyzeWithTone={(nextTone) =>
                  selected && void reanalyzeWithTone(selected, nextTone)
                }
                onRecord={() => {
                  if (selected?.triage) {
                    void recordReview(
                      { type: "record", triageId: selected.triage.id, draft: draftEdit },
                      selected.id,
                    );
                  }
                }}
                onDismiss={() =>
                  selected?.triage &&
                  void act({ type: "dismiss", triageId: selected.triage.id }, "Draft dismissed.")
                }
                onUndo={() => selected && void undoReview(selected.id)}
                onCopy={copyText}
              />
            </section>
          )}

          {tab === "desk" && deskView === "table" && (
            <section className="space-y-4">
              {/* Full-width filter & export bar for table view */}
              <div className="card card-border flex flex-wrap items-center justify-between gap-3 bg-base-100 px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <div
                    className="tabs tabs-box tabs-xs flex flex-nowrap items-center"
                    role="group"
                    aria-label="Table filter"
                  >
                    {(["all", "pending", "replied"] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        className={`tab whitespace-nowrap shrink-0 capitalize ${
                          filter === f ? "tab-active" : ""
                        }`}
                        aria-pressed={filter === f}
                        onClick={() => setFilter(f)}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                  {activeQuickFilter && (
                    <span className="inline-flex items-center gap-1 rounded border border-[#93C5FD] bg-[#EFF6FF] px-2 py-0.5 text-xs font-semibold text-[#1E40AF]">
                      Quick filter: {activeQuickFilter}
                      <button
                        type="button"
                        className="inline-flex h-5 w-5 items-center justify-center rounded border border-[#93C5FD] bg-white text-sm leading-none text-[#1E40AF] hover:bg-[#DBEAFE]"
                        onClick={() => setFilter("all")}
                        aria-label="Clear quick filter"
                        title="Clear quick filter"
                      >
                        ×
                      </button>
                    </span>
                  )}
                  <input
                    type="text"
                    className="input input-sm w-full sm:w-[240px] font-mono text-xs"
                    placeholder="Search reviews by text or author…"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    aria-label="Search reviews"
                  />
                  <select
                    className="select select-sm w-auto min-w-[120px]"
                    value={sourceFilter}
                    onChange={(e) => setSourceFilter(e.target.value)}
                    aria-label="Filter by source"
                  >
                    <option value="all">All sources</option>
                    {SOURCES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => void analyze(pendingIds)}
                    disabled={batchBusy || !pendingIds.length}
                  >
                    {batchBusy ? (
                      <span className="loading loading-spinner loading-xs" aria-hidden="true" />
                    ) : null}
                    {batchBusy
                      ? "Analyzing"
                      : pendingIds.length
                        ? `Analyze all (${pendingIds.length})`
                        : "Inbox analyzed"}
                  </button>
                  <button type="button" className="btn btn-outline btn-sm rd-mono" onClick={exportCsv}>
                    Export reviews CSV
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm rd-mono"
                    onClick={exportTriageCsv}
                  >
                    Export triage CSV
                  </button>
                </div>
              </div>

              <SortableTable
                reviews={visible}
                onSelect={(id) => setSelectedId(id)}
                selectedId={selectedId}
                onAnalyze={(id) => {
                  const target = visible.find((r) => r.id === id);
                  if (target) void analyzeOne(target);
                }}
                onRecord={(triageId, draft) => {
                  const reviewId = ws.reviews.find((r) => r.triage?.id === triageId)?.id ?? null;
                  void recordReview({ type: "record", triageId, draft }, reviewId);
                }}
                onDismiss={(triageId) =>
                  void act({ type: "dismiss", triageId }, "Draft dismissed.")
                }
                onCopy={(text) => copyText(text, "Draft copied to clipboard.")}
                onBulkRecord={bulkRecord}
                onBulkDismiss={bulkDismiss}
                onBulkCopy={bulkCopyDrafts}
              />
            </section>
          )}

          {tab === "autopilot" && (
            <AutopilotTab
              ws={ws}
              refresh={refresh}
              onNote={setNote}
              onOpenDesk={(id) => {
                setSelectedId(id);
                setTab("desk");
                setDeskView("queue");
              }}
            />
          )}
          {tab === "ledger" && <LedgerTab ws={ws} />}
          {tab === "settings" && <SettingsTab ws={ws} refresh={refresh} onNote={setNote} />}
        </div>
      </main>

      {undoTarget && (
        <div
          role="status"
          aria-live="polite"
          aria-label="Reply recorded"
          className="fixed bottom-4 right-4 z-50 flex max-w-[calc(100vw-2rem)] flex-wrap items-center gap-2.5 rounded-lg border border-base-300 bg-base-100 px-3.5 py-2.5 shadow-md print:hidden"
        >
          <span className="text-sm text-[#111827]">
            Reply copied and recorded in your workspace.
          </span>
          <button
            type="button"
            className="btn btn-outline btn-xs rd-mono"
            onClick={() => void undoReview(undoTarget)}
          >
            Undo
          </button>
        </div>
      )}
    </div>
  );
}
