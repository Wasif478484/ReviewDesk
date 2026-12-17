"use client";

import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { Stamp, PriorityBadge } from "@/components/shared/bits";
import { sortReviews, type SortKey, type SortState } from "@/lib/sort";
import type { ReviewData } from "@/types/reviewdesk";

interface SortableTableProps {
  reviews: ReviewData[];
  onSelect: (id: string) => void;
  selectedId: string | null;
  onAnalyze: (id: string) => void;
  onRecord: (triageId: string, draft: string) => void;
  onDismiss: (triageId: string) => void;
  onCopy: (text: string) => void;
  onBulkRecord: (triageIds: string[], drafts: string[]) => void;
  onBulkDismiss: (triageIds: string[]) => void;
  onBulkCopy: (items: { id: string; draft: string }[]) => void;
}

const SORTABLE_COLUMNS: { key: SortKey; label: string; widthClass?: string }[] = [
  { key: "stars", label: "★" },
  { key: "text", label: "Review text" },
  { key: "author", label: "Author" },
  { key: "date", label: "Date" },
  { key: "source", label: "Source" },
  { key: "priority", label: "Priority", widthClass: "w-24" },
  { key: "action", label: "Decision", widthClass: "w-28" },
];

export default function SortableTable({
  reviews,
  onSelect,
  selectedId,
  onAnalyze,
  onRecord,
  onDismiss,
  onCopy,
  onBulkRecord,
  onBulkDismiss,
  onBulkCopy,
}: SortableTableProps) {
  const [sort, setSort] = useState<SortState>(null);
  const [selectedRows, setSelectedRows] = useState<Set<string>>(new Set());

  const sorted = useMemo(() => sortReviews(reviews, sort), [reviews, sort]);

  const toggleSort = (key: SortKey) => {
    setSort((prev) => {
      if (!prev || prev.key !== key) return { key, dir: "asc" };
      if (prev.dir === "asc") return { key, dir: "desc" };
      return null;
    });
  };

  const toggleRow = (id: string) => {
    setSelectedRows((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allAnalyzable = useMemo(
    () => sorted.filter((r) => !r.hasReply && r.triage).map((r) => r.id),
    [sorted],
  );

  const allSelected =
    allAnalyzable.length > 0 && allAnalyzable.every((id) => selectedRows.has(id));

  const toggleAll = () => {
    if (allSelected) {
      setSelectedRows(new Set());
    } else {
      setSelectedRows(new Set(allAnalyzable));
    }
  };

  const bulkItems = useMemo(
    () =>
      sorted.filter(
        (r): r is ReviewData =>
          selectedRows.has(r.id) && !r.hasReply && r.triage != null,
      ),
    [sorted, selectedRows],
  );

  if (sorted.length === 0) {
    return (
      <div className="rd-empty">
        <p>No reviews under this filter.</p>
        <p className="text-xs text-[#6B7280]">Import CSV or analyze the demo inbox.</p>
      </div>
    );
  }

  return (
    <div className="card card-border bg-base-100 p-5">
      {bulkItems.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-base-300 bg-[#F6F7F9] p-3">
          <span className="font-mono text-xs font-semibold text-[#111827]">
            {bulkItems.length} selected
          </span>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn btn-primary btn-xs rd-mono"
              onClick={() =>
                onBulkRecord(
                  bulkItems.map((r) => r.triage!.id),
                  bulkItems.map((r) => r.triage!.draftReply ?? ""),
                )
              }
            >
              Record all {bulkItems.length}
            </button>
            <button
              type="button"
              className="btn btn-outline btn-xs rd-mono"
              onClick={() => onBulkDismiss(bulkItems.map((r) => r.triage!.id))}
            >
              Dismiss all
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-xs rd-mono"
              onClick={() =>
                onBulkCopy(bulkItems.map((r) => ({ id: r.id, draft: r.triage!.draftReply ?? "" })))
              }
            >
              Copy all drafts
            </button>
          </div>
        </div>
      )}

      <div className="rd-scroll overflow-x-auto">
        <table className="rd-table">
          <thead className="sticky top-0 z-10">
            <tr>
              <th className="w-10 text-center">
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={toggleAll}
                  className="checkbox checkbox-sm"
                  aria-label="Select all triaged pending reviews"
                />
              </th>
              {SORTABLE_COLUMNS.map((c) => {
                const isActive = sort?.key === c.key;
                const ariaSort = isActive
                  ? sort.dir === "asc"
                    ? "ascending"
                    : "descending"
                  : "none";
                return (
                  <th
                    key={c.key}
                    aria-sort={ariaSort}
                    className={`sortable text-left ${c.widthClass ?? ""}`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort(c.key)}
                      className="inline-flex items-center gap-1 text-left font-inherit uppercase tracking-inherit text-inherit hover:text-[#111827]"
                    >
                      <span>{c.label}</span>
                      {isActive ? (
                        sort.dir === "asc" ? (
                          <ArrowUp className="h-3.5 w-3.5 text-[#1D4ED8]" aria-hidden="true" />
                        ) : (
                          <ArrowDown className="h-3.5 w-3.5 text-[#1D4ED8]" aria-hidden="true" />
                        )
                      ) : (
                        <ArrowUpDown className="h-3.5 w-3.5 text-[#6B7280]" aria-hidden="true" />
                      )}
                    </button>
                  </th>
                );
              })}
              <th className="w-24 text-left">Lane</th>
              <th className="w-48 text-left">Actions</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((r) => {
              const isSel = r.id === selectedId;
              const rowSel = selectedRows.has(r.id);
              const lane = r.triage?.lane;
              const status = r.triage?.status;
              const triage = r.triage;
              return (
                <tr
                  key={r.id}
                  onClick={() => onSelect(r.id)}
                  onDoubleClick={() => {
                    if (!r.hasReply && triage) toggleRow(r.id);
                  }}
                  className={`group cursor-pointer ${isSel ? "selected" : ""} ${rowSel ? "bg-[#F6F7F9]" : ""}`}
                  aria-current={isSel ? "true" : undefined}
                >
                  <td className="w-10 text-center" onClick={(e) => e.stopPropagation()}>
                    {!r.hasReply && triage ? (
                      <input
                        type="checkbox"
                        checked={rowSel}
                        onChange={() => toggleRow(r.id)}
                        className="checkbox checkbox-sm"
                        aria-label={`Select review by ${r.author || "Reviewer"}`}
                      />
                    ) : null}
                  </td>
                  <td className="font-mono text-xs font-semibold text-[#111827]">
                    {r.stars == null ? "—" : r.stars}
                  </td>
                  <td className="text-sm leading-snug text-[#374151]">
                    <div className="line-clamp-2 max-w-md">{r.text || "(star rating only)"}</div>
                  </td>
                  <td className="font-mono text-xs text-[#374151]">{r.author || "Reviewer"}</td>
                  <td className="font-mono text-xs whitespace-nowrap text-[#374151]">
                    {r.date || "—"}
                  </td>
                  <td className="font-mono text-xs text-[#6B7280]">{r.source}</td>
                  <td>
                    <PriorityBadge priority={triage?.priority} />
                  </td>
                  <td>
                    {r.hasReply ? (
                      <span className="badge badge-soft badge-success font-mono text-[10px]">
                        {r.replyMode === "sent" ? "sent" : "recorded"}
                      </span>
                    ) : triage ? (
                      <Stamp action={triage.action} />
                    ) : (
                      <span className="badge badge-outline font-mono text-[10px]">not analyzed</span>
                    )}
                  </td>
                  <td>
                    {lane === "auto" && status === "pending" ? (
                      <span className="font-mono text-xs text-[#854D0E]">auto·pending</span>
                    ) : lane === "queue" ? (
                      <span className="font-mono text-xs text-[#6B7280]">queue</span>
                    ) : lane === "done" ? (
                      <span className="font-mono text-xs text-[#15803D]">done</span>
                    ) : (
                      <span className="font-mono text-xs text-[#6B7280]">—</span>
                    )}
                  </td>
                  <td onClick={(e) => e.stopPropagation()}>
                    <div className="rd-action-row">
                      {!r.hasReply && triage ? (
                        <>
                          <button
                            type="button"
                            className="btn btn-primary btn-xs rd-mono"
                            onClick={() => onRecord(triage.id, triage.draftReply ?? "")}
                            disabled={lane === "auto" && status === "pending"}
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            className="btn btn-outline btn-xs rd-mono"
                            onClick={() => onDismiss(triage.id)}
                          >
                            Dismiss
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-xs rd-mono"
                            onClick={() => onCopy(triage.draftReply ?? "")}
                            disabled={!triage.draftReply}
                          >
                            Copy
                          </button>
                        </>
                      ) : !r.hasReply && !triage ? (
                        <button
                          type="button"
                          className="btn btn-outline btn-xs rd-mono"
                          onClick={() => onAnalyze(r.id)}
                        >
                          Analyze
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-ghost btn-xs rd-mono"
                          onClick={() => onCopy(r.replyText ?? "")}
                        >
                          Copy reply
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
