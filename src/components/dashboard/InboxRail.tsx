"use client";

import { useEffect, useState } from "react";
import { Download, Search, Sparkles, Upload } from "lucide-react";
import { PriorityBadge, Stamp, Stars } from "@/components/shared/bits";
import type { ReviewData } from "@/types/reviewdesk";

export type InboxFilter =
  | "all"
  | "pending"
  | "replied"
  | "hold"
  | "check_facts"
  | "low_unreplied"
  | "roman_urdu";

export const QUICK_FILTERS: { value: InboxFilter; label: string }[] = [
  { value: "hold", label: "Hold" },
  { value: "check_facts", label: "Check Facts" },
  { value: "low_unreplied", label: "1–2★ Unreplied" },
  { value: "roman_urdu", label: "Roman Urdu" },
];

const DAY_MS = 24 * 60 * 60 * 1000;

interface InboxRailProps {
  reviews: ReviewData[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  filter: InboxFilter;
  onFilterChange: (f: InboxFilter) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  sourceFilter: string;
  onSourceFilterChange: (source: string) => void;
  sources: readonly string[];
  pendingCount: number;
  batchBusy: boolean;
  onAnalyzeAll: () => void;
  googleConnected: boolean;
  onFetchGoogle: () => void;
  onImportCsv: (csv: string, source: string) => Promise<boolean>;
  onExportReviewsCsv: () => void;
  onExportTriageCsv: () => void;
}

export default function InboxRail({
  reviews,
  selectedId,
  onSelect,
  filter,
  onFilterChange,
  searchQuery,
  onSearchChange,
  sourceFilter,
  onSourceFilterChange,
  sources,
  pendingCount,
  batchBusy,
  onAnalyzeAll,
  googleConnected,
  onFetchGoogle,
  onImportCsv,
  onExportReviewsCsv,
  onExportTriageCsv,
}: InboxRailProps) {
  const [showImport, setShowImport] = useState(false);
  const [csvText, setCsvText] = useState("");
  const [importSource, setImportSource] = useState("imported");
  const [importing, setImporting] = useState(false);
  const [nowMs, setNowMs] = useState<number | null>(null);

  // Compute "now" after mount so SSR and hydration markup always match.
  useEffect(() => {
    setNowMs(Date.now());
  }, []);

  async function handleImport() {
    if (!csvText.trim()) return;
    setImporting(true);
    try {
      const ok = await onImportCsv(csvText, importSource);
      if (ok) {
        setCsvText("");
        setShowImport(false);
      }
    } finally {
      setImporting(false);
    }
  }

  return (
    <aside
      className="card card-border flex max-h-[76vh] flex-col bg-base-100 p-4"
      aria-label="Review inbox queue"
    >
      {/* Non-wrapping filter tabs + source dropdown */}
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <div
          className="tabs tabs-box tabs-xs flex flex-nowrap items-center shrink-0"
          role="group"
          aria-label="Inbox filter"
        >
          {(["all", "pending", "replied"] as const).map((f) => (
            <button
              key={f}
              type="button"
              className={`tab whitespace-nowrap shrink-0 capitalize ${filter === f ? "tab-active" : ""}`}
              aria-pressed={filter === f}
              onClick={() => onFilterChange(f)}
            >
              {f}
            </button>
          ))}
        </div>

        <select
          className="select select-xs w-auto min-w-[106px] shrink-0"
          value={sourceFilter}
          onChange={(e) => onSourceFilterChange(e.target.value)}
          aria-label="Filter by source"
        >
          <option value="all">All sources</option>
          {sources.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>

      {/* Quick-filter pills: click active pill again to clear back to all */}
      <div className="mb-2.5 flex flex-wrap gap-1.5" role="group" aria-label="Quick filters">
        {QUICK_FILTERS.map((q) => {
          const active = filter === q.value;
          return (
            <button
              key={q.value}
              type="button"
              aria-pressed={active}
              onClick={() => onFilterChange(active ? "all" : q.value)}
              className={`btn btn-xs ${active ? "btn-primary" : "btn-outline"}`}
            >
              {q.label}
            </button>
          );
        })}
      </div>

      {/* Search input */}
      <label className="input input-sm mb-2.5 flex w-full items-center gap-2">
        <Search className="h-3.5 w-3.5 shrink-0 text-[#6B7280]" aria-hidden="true" />
        <input
          type="text"
          className="min-w-0 flex-1 font-mono text-xs"
          placeholder="Search reviews by text or author…"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          aria-label="Search reviews"
        />
      </label>

      {/* Primary batch & import/export controls */}
      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          className="btn btn-primary btn-xs gap-1"
          onClick={onAnalyzeAll}
          disabled={batchBusy || pendingCount === 0}
        >
          {batchBusy ? (
            <span className="loading loading-spinner loading-xs" aria-hidden="true" />
          ) : (
            <Sparkles className="h-3 w-3" aria-hidden="true" />
          )}
          <span>
            {batchBusy
              ? "Analyzing"
              : pendingCount > 0
                ? `Analyze all (${pendingCount})`
                : "Inbox analyzed"}
          </span>
        </button>

        {googleConnected && (
          <button type="button" className="btn btn-outline btn-xs" onClick={onFetchGoogle}>
            Fetch from Google
          </button>
        )}

        <button
          type="button"
          className="btn btn-outline btn-xs gap-1"
          aria-expanded={showImport}
          onClick={() => setShowImport((prev) => !prev)}
        >
          <Upload className="h-3 w-3" aria-hidden="true" />
          <span>Import CSV</span>
        </button>

        <button
          type="button"
          className="btn btn-outline btn-xs rd-mono gap-1"
          onClick={onExportReviewsCsv}
        >
          <Download className="h-3 w-3" aria-hidden="true" />
          <span>Export reviews CSV</span>
        </button>

        <button
          type="button"
          className="btn btn-outline btn-xs rd-mono gap-1"
          onClick={onExportTriageCsv}
        >
          <Download className="h-3 w-3" aria-hidden="true" />
          <span>Export triage CSV</span>
        </button>
      </div>

      {showImport && (
        <div className="mb-3 space-y-2 rounded-lg border border-base-300 bg-base-200 p-2.5">
          <textarea
            className="textarea min-h-[76px] w-full font-mono text-xs"
            placeholder={'stars,text per line, e.g. 4,"Great food but slow service"'}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            aria-label="CSV import"
          />
          <div className="flex items-center gap-2">
            <select
              className="select select-xs w-auto min-w-[116px]"
              value={importSource}
              onChange={(e) => setImportSource(e.target.value)}
              aria-label="Import source"
            >
              {sources
                .filter((s) => s !== "demo" && s !== "google")
                .map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
            </select>
            <button
              type="button"
              className="btn btn-neutral btn-xs flex-1"
              onClick={handleImport}
              disabled={importing || !csvText.trim()}
            >
              {importing ? "Importing…" : "Import reviews"}
            </button>
          </div>
        </div>
      )}

      {/* Compact review queue cards */}
      <div className="rd-scroll -mx-1 flex-1 space-y-2 overflow-y-auto px-1" role="list">
        {reviews.length === 0 ? (
          <div className="rd-empty py-8">
            <p>Nothing here under this filter.</p>
          </div>
        ) : (
          reviews.map((r) => {
            const isSel = r.id === selectedId;
            const parsedDate = Date.parse(r.date);
            const staleUnreplied =
              !r.hasReply &&
              nowMs !== null &&
              Number.isFinite(parsedDate) &&
              nowMs - parsedDate > DAY_MS;
            return (
              <button
                key={r.id}
                type="button"
                role="listitem"
                onClick={() => onSelect(r.id)}
                aria-current={isSel ? "true" : undefined}
                className={`w-full rounded-lg border p-3 text-left transition-colors ${
                  isSel
                    ? "border-primary border-l-4 bg-base-200"
                    : "border-base-300 bg-base-100 hover:bg-base-200/60"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Stars stars={r.stars} />
                    {r.triage?.priority && <PriorityBadge priority={r.triage.priority} />}
                    {staleUnreplied && (
                      <span
                        className="badge badge-ghost badge-sm font-mono text-[10px]"
                        title="Unreplied for more than 24 hours"
                        aria-label="Unreplied for more than 24 hours"
                      >
                        <span aria-hidden="true">&gt;24h</span>
                        <span className="sr-only">Unreplied for more than 24 hours</span>
                      </span>
                    )}
                  </div>
                  {r.hasReply ? (
                    <span className="badge badge-soft badge-success font-mono text-[10px]">
                      {r.replyMode === "sent" ? "sent" : "recorded"}
                    </span>
                  ) : r.triage ? (
                    <Stamp action={r.triage.action} />
                  ) : (
                    <span className="badge badge-outline font-mono text-[10px]">not analyzed</span>
                  )}
                </div>

                <p className="mt-1.5 line-clamp-2 text-sm leading-snug text-[#111827]">
                  {r.text || "(no text, star rating only)"}
                </p>

                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="rd-mono truncate">
                    {r.author || "Reviewer"} · {r.date || "recent"}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {r.triage?.reviewLanguage && r.triage.reviewLanguage !== "unknown" && (
                      <span className="rd-chip !py-0.5 !px-1.5 !text-[10px]">
                        {r.triage.reviewLanguage}
                      </span>
                    )}
                    <span className="rd-mono text-[11px]">{r.source}</span>
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
}
