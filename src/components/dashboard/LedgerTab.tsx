"use client";

/**
 * LedgerTab.tsx, the audit ledger: every decision, approval, veto and undo
 * with reasons, newest first. Rendered as a daisyUI table. A weekly summary
 * of workspace metrics sits above the table and prints cleanly.
 */

import { Download, Printer } from "lucide-react";
import { escapeCsvCell } from "@/lib/csv";
import type { WorkspaceData } from "@/types/reviewdesk";
import { ACTION_META } from "@/types/reviewdesk";

const DAY_MS = 24 * 60 * 60 * 1000;
const ACTION_ORDER = ["reply", "reply_needs_owner", "hold", "report"] as const;
const PRIORITY_ORDER = ["urgent", "normal", "low"] as const;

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

export default function LedgerTab({ ws }: { ws: WorkspaceData }) {
  const fmt = (ts: string) => {
    const d = new Date(ts);
    return `${d.toLocaleDateString()} ${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
  };

  // Weekly summary window: the last 7 days up to now.
  const nowMs = Date.now();
  const weekStartMs = nowMs - 7 * DAY_MS;
  const fmtDay = (ms: number) =>
    new Date(ms).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
  const startIso = new Date(weekStartMs).toISOString().slice(0, 10);
  const endIso = new Date(nowMs).toISOString().slice(0, 10);

  const totalReviews = ws.reviews.length;
  const repliedCount = ws.reviews.filter((r) => r.hasReply).length;
  const replyRatePct = totalReviews ? Math.round((repliedCount / totalReviews) * 100) : 0;
  const recordedThisWeek = ws.reviews.filter((r) => {
    if (!r.repliedAt) return false;
    const ts = Date.parse(r.repliedAt);
    return Number.isFinite(ts) && ts >= weekStartMs && ts <= nowMs;
  }).length;

  const actionCounts: Record<string, number> = {
    reply: 0,
    reply_needs_owner: 0,
    hold: 0,
    report: 0,
  };
  const priorityCounts: Record<string, number> = { urgent: 0, normal: 0, low: 0 };
  for (const r of ws.reviews) {
    const t = r.triage;
    if (!t) continue;
    if (t.action in actionCounts) actionCounts[t.action] += 1;
    if (t.priority in priorityCounts) priorityCounts[t.priority] += 1;
  }
  const ledgerEntriesThisWeek = ws.audits.filter((a) => {
    const ts = Date.parse(a.timestamp);
    return Number.isFinite(ts) && ts >= weekStartMs && ts <= nowMs;
  }).length;

  function exportWeeklyCsv() {
    const rows: [string, string | number][] = [
      ["period_start", startIso],
      ["period_end", endIso],
      ["total_reviews", totalReviews],
      ["replied", repliedCount],
      ["reply_rate_pct", replyRatePct],
      ["recorded_this_week", recordedThisWeek],
      ["action_reply", actionCounts.reply],
      ["action_check_facts", actionCounts.reply_needs_owner],
      ["action_hold", actionCounts.hold],
      ["action_report", actionCounts.report],
      ["priority_urgent", priorityCounts.urgent],
      ["priority_normal", priorityCounts.normal],
      ["priority_low", priorityCounts.low],
      ["holds", actionCounts.hold],
      ["reports", actionCounts.report],
      ["ledger_entries_this_week", ledgerEntriesThisWeek],
    ];
    const csv = [
      "metric,value",
      ...rows.map((row) => row.map((cell) => escapeCsvCell(cell)).join(",")),
    ].join("\n");
    triggerCsvDownload(csv, `reviewdesk-weekly-summary-${endIso}.csv`);
  }

  return (
    <section className="card card-border bg-base-100 p-6 print:border-0 print:p-0 print:shadow-none">
      <div className="rd-double-rule mb-5 print:hidden" />
      <div className="mb-5 flex items-baseline justify-between">
        <div>
          <div className="rd-kicker mb-1">The ledger</div>
          <h2 className="rd-display text-xl">Every decision, on the record</h2>
        </div>
        <span className="rd-mono">{ws.audits.length} entries</span>
      </div>

      {/* Weekly summary */}
      <div
        className="mb-5 rounded-lg border border-base-300 bg-base-100 p-4 print:mb-0 print:border-0 print:p-0"
        aria-label="Weekly summary"
      >
        <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="rd-display text-base">Weekly summary</h3>
            <p className="text-xs text-[#374151]">
              Window: last 7 days ({fmtDay(weekStartMs)} – {fmtDay(nowMs)})
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <button type="button" className="btn btn-outline btn-xs gap-1" onClick={exportWeeklyCsv}>
              <Download className="h-3 w-3" aria-hidden="true" />
              Export weekly summary CSV
            </button>
            <button
              type="button"
              className="btn btn-outline btn-xs gap-1"
              onClick={() => window.print()}
            >
              <Printer className="h-3 w-3" aria-hidden="true" />
              Print weekly summary
            </button>
          </div>
        </div>

        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {[
            { label: "Total reviews", value: totalReviews },
            { label: "Replied", value: repliedCount },
            { label: "Reply rate", value: `${replyRatePct}%` },
            { label: "Recorded this week", value: recordedThisWeek },
            { label: "Ledger entries this week", value: ledgerEntriesThisWeek },
          ].map((item) => (
            <div
              key={item.label}
              className="rounded-md border border-base-300 bg-base-200 px-3 py-2"
            >
              <dt className="text-xs font-semibold uppercase tracking-wide text-[#374151]">
                {item.label}
              </dt>
              <dd className="rd-num text-lg text-[#111827]">{item.value}</dd>
            </div>
          ))}
        </dl>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-base-300 pt-3 text-xs text-[#374151]">
          <span className="rd-kicker">Actions</span>
          {ACTION_ORDER.map((key) => (
            <span key={key} className="inline-flex items-center gap-1.5">
              <span>{ACTION_META[key].label}</span>
              <span className="rd-num text-sm text-[#111827]">{actionCounts[key]}</span>
            </span>
          ))}
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#374151]">
          <span className="rd-kicker">Priority</span>
          {PRIORITY_ORDER.map((key) => (
            <span key={key} className="inline-flex items-center gap-1.5">
              <span className="capitalize">{key}</span>
              <span className="rd-num text-sm text-[#111827]">{priorityCounts[key]}</span>
            </span>
          ))}
          <span className="hidden h-4 w-px bg-base-300 sm:inline-block" aria-hidden="true" />
          <span className="inline-flex items-center gap-1.5">
            <span>Holds</span>
            <span className="rd-num text-sm text-[#111827]">{actionCounts.hold}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span>Reports</span>
            <span className="rd-num text-sm text-[#111827]">{actionCounts.report}</span>
          </span>
        </div>

        <p className="mt-3 text-xs text-[#374151]">
          Recorded this week counts replies recorded inside the window. Total, replied, action and
          priority counts cover all {totalReviews} review{totalReviews === 1 ? "" : "s"} in the
          workspace; ledger entries this week come from the audit log.
        </p>
      </div>

      {ws.audits.length === 0 ? (
        <p className="rd-mono py-8 text-center print:hidden">
          No entries yet. Analyze a review to start the ledger.
        </p>
      ) : (
        <div className="rd-scroll max-h-[64vh] overflow-y-auto pr-1 print:hidden">
          <table className="table table-sm">
            <thead>
              <tr>
                <th className="rd-kicker">When</th>
                <th className="rd-kicker">Action</th>
                <th className="rd-kicker">Status</th>
                <th className="rd-kicker">Actor</th>
                <th className="rd-kicker">Detail</th>
              </tr>
            </thead>
            <tbody>
              {ws.audits.map((a) => {
                const meta = ACTION_META[a.action];
                const statusBadge =
                  a.status === "failed"
                    ? "badge-error"
                    : a.status === "recorded_demo" || a.status === "sent"
                      ? "badge-success"
                      : a.status === "deferred" || a.status === "dry_run"
                        ? "badge-warning"
                        : "badge-ghost";
                return (
                  <tr key={a.id} className="align-top">
                    <td className="whitespace-nowrap font-mono text-xs font-semibold text-[#111827]">
                      {fmt(a.timestamp)}
                    </td>
                    <td>
                      <span className="badge badge-ghost badge-sm font-mono">
                        {meta?.label ?? (a.action || "(none)")}
                      </span>
                    </td>
                    <td>
                      <span className={`badge badge-soft badge-sm font-mono ${statusBadge}`}>
                        {a.status.replace(/_/g, " ")}
                      </span>
                    </td>
                    <td className="font-mono text-xs text-[#6B7280]">{a.actor}</td>
                    <td className="min-w-0">
                      {a.excerpt && (
                        <p className="line-clamp-1 text-sm text-[#374151]">
                          &ldquo;{a.excerpt}&rdquo;
                        </p>
                      )}
                      {a.reasons.length > 0 && (
                        <p className="mt-0.5 text-xs text-[#6B7280]">{a.reasons.join(" · ")}</p>
                      )}
                      {a.error && <p className="mt-0.5 text-xs text-error">{a.error}</p>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
