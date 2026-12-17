"use client";

import type { Tone } from "@/lib/engine/prompts";
import { CheckFactsCard, Stars, TriageBanner } from "@/components/shared/bits";
import DraftEditor from "@/components/dashboard/DraftEditor";
import type { BusinessData, ReviewData } from "@/types/reviewdesk";

interface ReviewDetailProps {
  review: ReviewData | null;
  business: BusinessData | null;
  busyReview: boolean;
  draftEdit: string;
  onDraftChange: (next: string) => void;
  draftHistory: string[];
  onSnapshotHistory: (version: string) => void;
  onRevertDraft: (version: string) => void;
  tone: Tone;
  onAnalyzeOne: (review: ReviewData) => void;
  onReanalyzeWithTone: (tone: Tone) => void;
  onRecord: () => void;
  onDismiss: () => void;
  onUndo: () => void;
  onCopy: (text: string, label: string) => void;
}

export default function ReviewDetail({
  review,
  business,
  busyReview,
  draftEdit,
  onDraftChange,
  draftHistory,
  onSnapshotHistory,
  onRevertDraft,
  tone,
  onAnalyzeOne,
  onReanalyzeWithTone,
  onRecord,
  onDismiss,
  onUndo,
  onCopy,
}: ReviewDetailProps) {
  if (!review) {
    return (
      <div className="card card-border bg-base-100 p-10 text-center rd-mono">
        Select a review from the inbox.
      </div>
    );
  }

  const reviewTranslation = review.triage?.reviewTranslation?.trim() ?? "";
  const draftTranslation = review.triage?.draftTranslation?.trim() ?? "";

  return (
    <div className="space-y-4">
      {/* Review header & body */}
      <div className="card card-border bg-base-100 p-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <Stars stars={review.stars} />
            <span className="rd-mono">
              {review.author || "Reviewer"} · {review.date || "recent"}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="rd-chip !py-0.5 !px-2 !text-[11px]">{review.source}</span>
            <span className="badge badge-ghost font-mono">
              {review.triage?.reviewLanguage || "(unanalyzed)"}
            </span>
          </div>
        </div>
        <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-[#111827]">
          {review.text || "(no text, star rating only)"}
        </p>
      </div>

      {/* Unanalyzed state */}
      {!review.triage && (
        <div className="card card-border bg-base-100 p-6 text-center">
          <p className="rd-mono mb-4">Not analyzed yet.</p>
          <button
            type="button"
            className="btn btn-neutral"
            onClick={() => onAnalyzeOne(review)}
            disabled={busyReview}
          >
            {busyReview ? (
              <span className="loading loading-spinner loading-sm" aria-hidden="true" />
            ) : null}
            {busyReview ? "Thinking" : "Analyze this review"}
          </button>
        </div>
      )}

      {/* Triage decision & reply editor */}
      {review.triage && (
        <>
          <TriageBanner triage={review.triage} />

          {(reviewTranslation || draftTranslation) && (
            <section
              className="card card-border sticky top-16 z-10 bg-base-100 p-4"
              aria-label="Side-by-side translation"
            >
              <div
                className={`grid gap-3 ${
                  reviewTranslation && draftTranslation ? "md:grid-cols-2" : "grid-cols-1"
                }`}
              >
                {reviewTranslation && (
                  <div className="min-w-0">
                    <div className="rd-kicker mb-1">Review translation</div>
                    <p dir="auto" className="whitespace-pre-wrap text-sm leading-snug text-[#374151]">
                      {reviewTranslation}
                    </p>
                  </div>
                )}
                {draftTranslation && (
                  <div className="min-w-0">
                    <div className="rd-kicker mb-1">Draft translation</div>
                    <p dir="auto" className="whitespace-pre-wrap text-sm leading-snug text-[#374151]">
                      {draftTranslation}
                    </p>
                  </div>
                )}
              </div>
            </section>
          )}

          {review.triage.draftReply && (
            <DraftEditor
              review={review}
              business={business}
              draftEdit={draftEdit}
              onDraftChange={onDraftChange}
              draftHistory={draftHistory}
              onSnapshotHistory={onSnapshotHistory}
              onRevertDraft={onRevertDraft}
              tone={tone}
              onReanalyzeWithTone={onReanalyzeWithTone}
              busyTone={busyReview}
              onRecord={onRecord}
              onDismiss={onDismiss}
              onUndo={onUndo}
              onCopy={onCopy}
            />
          )}

          {review.hasReply && !review.triage.draftReply && (
            <div className="card card-border space-y-3 bg-base-100 p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="badge badge-soft badge-success font-mono">
                  {review.replyMode === "sent"
                    ? "Sent via Google API"
                    : "Recorded in your workspace"}
                </span>
                <div className="flex gap-2">
                  <button type="button" className="btn btn-outline btn-sm" onClick={onUndo}>
                    Undo
                  </button>
                  {review.replyText && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm rd-mono"
                      onClick={() => onCopy(review.replyText ?? "", "Reply copied to clipboard.")}
                    >
                      Copy reply
                    </button>
                  )}
                </div>
              </div>
              {review.replyText && (
                <p className="whitespace-pre-wrap rounded-lg border border-base-300 bg-base-200 p-3.5 text-sm text-[#111827]">
                  {review.replyText}
                </p>
              )}
            </div>
          )}

          {(review.triage.action === "hold" || review.triage.action === "reply_needs_owner") &&
            (review.triage.ownerChecklist.length > 0 || review.triage.flags.length > 0) && (
              <div className="card card-border bg-base-100 p-6">
                <CheckFactsCard triage={review.triage} />
              </div>
            )}

          {review.triage.action === "report" && review.triage.reportNote && (
            <div className="card card-border bg-base-100 p-6">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="rd-kicker">For Google&apos;s report form</span>
                <button
                  type="button"
                  className="btn btn-outline btn-xs rd-mono"
                  onClick={() =>
                    onCopy(review.triage?.reportNote ?? "", "Report note copied to clipboard.")
                  }
                >
                  Copy report note
                </button>
              </div>
              <p className="text-sm text-[#374151]">{review.triage.reportNote}</p>
              <p className="rd-mono mt-3">
                Submit via Google&apos;s own &ldquo;report review&rdquo; option. Copy this note.
              </p>
            </div>
          )}

          {!review.hasReply && (
            <div className="rounded-lg border border-base-300 bg-base-200 p-3 text-xs text-[#6B7280]">
              <span className="rd-kicker mb-1 block">Keyboard shortcuts</span>
              <span className="font-mono text-[#111827]">A</span> Analyze ·{" "}
              <span className="font-mono text-[#111827]">R</span> Record ·{" "}
              <span className="font-mono text-[#111827]">C</span> Copy draft ·{" "}
              <span className="font-mono text-[#111827]">D</span> Dismiss ·{" "}
              <span className="font-mono text-[#111827]">V</span> Revert draft
            </div>
          )}
        </>
      )}
    </div>
  );
}
