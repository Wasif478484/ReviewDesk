"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { Breakdown, Distribution } from "@/components/shared/bits";
import { ACTION_META, type ReviewData, type WorkspaceData } from "@/types/reviewdesk";

interface DeskStatsBarProps {
  stats: WorkspaceData["stats"];
  analytics?: WorkspaceData["analytics"];
  reviews: ReviewData[];
}

const ACTION_ORDER = ["hold", "reply_needs_owner", "reply", "report"] as const;

export default function DeskStatsBar({ stats, analytics, reviews }: DeskStatsBarProps) {
  const [expanded, setExpanded] = useState(false);

  const replyRate = stats.total ? Math.round((stats.replied / stats.total) * 100) : 0;
  const rated = reviews.filter((r) => typeof r.stars === "number");
  const avgStars = rated.length
    ? (rated.reduce((sum, r) => sum + (r.stars ?? 0), 0) / rated.length).toFixed(1)
    : "—";

  const actionCounts = analytics?.actionCounts ?? {};

  return (
    <section
      className="card card-border mb-5 bg-base-100 px-4 py-3"
      aria-label="Desk summary metrics"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2.5">
        {/* Primary KPI strip */}
        <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2">
          <div className="flex items-baseline gap-2">
            <span className="rd-kicker">In inbox</span>
            <span className="rd-num text-lg text-[#111827]">{stats.total}</span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="rd-kicker">Pending</span>
            <span className="rd-num text-lg text-[#111827]">{stats.pending}</span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="rd-kicker">Replied</span>
            <span className="rd-num text-lg text-[#1D4ED8]">{stats.replied}</span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="rd-kicker">Reply rate</span>
            <span className="rd-num text-lg text-[#1D4ED8]">{replyRate}%</span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="rd-kicker">Recorded today</span>
            <span className="rd-num text-lg text-[#111827]">{stats.recordedToday}</span>
          </div>
        </div>

        {/* Inline action counts + rating summary + expand toggle */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1.5" aria-label="Action counts">
            {ACTION_ORDER.map((key) => {
              const meta = ACTION_META[key];
              const count = actionCounts[key] ?? 0;
              return (
                <span key={key} className={`${meta.stamp} !py-0.5 !px-2 !text-[11px]`}>
                  <span>{meta.label}</span>
                  <span className="tabular-nums">{count}</span>
                </span>
              );
            })}
          </div>

          <span className="rd-chip !py-0.5 !px-2 !text-[11px]" title="Average star rating">
            <span className="text-[#B45309]" aria-hidden="true">
              ★
            </span>
            <span>{avgStars}</span>
            <span className="text-[#6B7280]">({rated.length})</span>
          </span>

          <button
            type="button"
            className="btn btn-ghost btn-xs rd-mono gap-1"
            aria-expanded={expanded}
            onClick={() => setExpanded((prev) => !prev)}
          >
            <span>{expanded ? "Hide details" : "Ratings & breakdown"}</span>
            {expanded ? (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="mt-3 grid gap-6 border-t border-base-300 pt-3 md:grid-cols-[1fr_280px]">
          {analytics ? (
            <div className="grid gap-5 sm:grid-cols-3">
              <Breakdown
                title="Actions"
                counts={analytics.actionCounts}
                order={["hold", "reply_needs_owner", "reply", "report"]}
                labels={{
                  hold: ACTION_META.hold.label,
                  reply_needs_owner: ACTION_META.reply_needs_owner.label,
                  reply: ACTION_META.reply.label,
                  report: ACTION_META.report.label,
                }}
              />
              <Breakdown
                title="Priority"
                counts={analytics.priorityCounts}
                order={["urgent", "normal", "low"]}
                labels={{ urgent: "Urgent", normal: "Normal", low: "Low" }}
              />
              <Breakdown
                title="Sources"
                counts={analytics.sourceCounts}
                order={Object.keys(analytics.sourceCounts)}
                labels={Object.fromEntries(
                  Object.keys(analytics.sourceCounts).map((k) => [k, k]),
                )}
              />
            </div>
          ) : (
            <p className="rd-mono text-xs">Analyze reviews to populate breakdown counts.</p>
          )}
          <div>
            <span className="rd-kicker mb-2 block">Rating distribution</span>
            <Distribution reviews={reviews} />
          </div>
        </div>
      )}
    </section>
  );
}
