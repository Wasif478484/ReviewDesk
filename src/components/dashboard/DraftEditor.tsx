"use client";

import { useMemo } from "react";
import { AlertTriangle, CheckCircle2, Copy, RotateCcw } from "lucide-react";
import { checkDraft, TONES, type Tone } from "@/lib/engine/prompts";
import { findBannedPhrases } from "@/lib/brand-voice";
import {
  CopyReviewAndReply,
  ReplyComposer,
  ReplyTemplates,
} from "@/components/shared/bits";
import { TONE_LABELS, type BusinessData, type ReviewData } from "@/types/reviewdesk";

/** Prepend the owner's greeting and append the sign-off for clipboard copies. */
export function formatReplyForCopy(text: string, business: BusinessData | null): string {
  const trimmed = text.trim();
  if (!trimmed) return text;
  let out = trimmed;
  const greeting = business?.greeting?.trim();
  if (greeting && !out.toLowerCase().startsWith(greeting.toLowerCase())) {
    out = `${greeting}\n\n${out}`;
  }
  const signOff = business?.signOff?.trim();
  if (signOff && !out.endsWith(signOff)) {
    out = `${out}\n\n${signOff}`;
  }
  return out;
}

interface DraftEditorProps {
  review: ReviewData;
  business: BusinessData | null;
  draftEdit: string;
  onDraftChange: (next: string) => void;
  draftHistory: string[];
  onSnapshotHistory: (version: string) => void;
  onRevertDraft: (version: string) => void;
  tone: Tone;
  onReanalyzeWithTone: (tone: Tone) => void;
  busyTone: boolean;
  onRecord: () => void;
  onDismiss: () => void;
  onUndo: () => void;
  onCopy: (text: string, label: string) => void;
}

export default function DraftEditor({
  review,
  business,
  draftEdit,
  onDraftChange,
  draftHistory,
  onSnapshotHistory,
  onRevertDraft,
  tone,
  onReanalyzeWithTone,
  busyTone,
  onRecord,
  onDismiss,
  onUndo,
  onCopy,
}: DraftEditorProps) {
  const triage = review.triage!;
  const originalDraft = triage.draftReply ?? "";
  const activeDraft = draftEdit || originalDraft;
  const isEdited = draftEdit !== originalDraft;

  const safetyProblems = useMemo(
    () =>
      checkDraft(
        draftEdit,
        {
          allowed_offers: business?.allowedOffers,
          contact_line: business?.contactLine,
        },
        triage.draftTranslation,
      ),
    [draftEdit, business?.allowedOffers, business?.contactLine, triage.draftTranslation],
  );

  const bannedHits = useMemo(
    () =>
      findBannedPhrases(
        `${activeDraft}\n${triage.draftTranslation ?? ""}`,
        business?.bannedPhrases ?? [],
      ),
    [activeDraft, triage.draftTranslation, business?.bannedPhrases],
  );

  function handleCopyAndRecord() {
    const formatted = formatReplyForCopy(activeDraft, business);
    if (formatted) {
      void navigator.clipboard?.writeText(formatted).catch(() => {});
    }
    onRecord();
  }

  function handleInsertTemplate(phrase: string) {
    if (draftEdit.trim()) {
      onSnapshotHistory(draftEdit);
    }
    onDraftChange(draftEdit ? `${draftEdit.trimEnd()} ${phrase}` : phrase);
  }

  function handleResetOriginal() {
    if (isEdited && draftEdit.trim()) {
      onSnapshotHistory(draftEdit);
    }
    onDraftChange(originalDraft);
  }

  function handleRevertVersion(version: string) {
    if (draftEdit !== version && draftEdit.trim()) {
      onSnapshotHistory(draftEdit);
    }
    onRevertDraft(version);
  }

  return (
    <div className="card card-border space-y-4 bg-base-100 p-6">
      {/* Tone selector + draft safety pill */}
      {!review.hasReply && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-base-300 pb-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rd-kicker">Tone</span>
            <div className="rd-tabs" role="group" aria-label="Reply tone">
              {TONES.map((t) => {
                const active = tone === t;
                return (
                  <button
                    key={t}
                    type="button"
                    disabled={busyTone}
                    aria-pressed={active}
                    onClick={() => onReanalyzeWithTone(t)}
                    className={`rd-tab !min-h-[30px] !px-2.5 !py-1 ${active ? "rd-tab-active" : ""}`}
                  >
                    {TONE_LABELS[t] ?? t}
                  </button>
                );
              })}
            </div>
            {busyTone && (
              <span className="inline-flex items-center gap-1.5 rd-mono text-xs text-[#1D4ED8]">
                <span className="loading loading-spinner loading-xs" aria-hidden="true" />
                Updating draft…
              </span>
            )}
          </div>

          {safetyProblems.length === 0 ? (
            <span
              className="inline-flex items-center gap-1.5 rounded border px-2.5 py-1 font-mono text-xs font-semibold"
              style={{
                background: "#ECFDF3",
                borderColor: "rgba(21, 128, 61, 0.3)",
                color: "#15803D",
              }}
            >
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Policy checks passed
            </span>
          ) : (
            <span
              className="inline-flex items-center gap-1.5 rounded border px-2.5 py-1 font-mono text-xs font-semibold"
              style={{
                background: "#FBF3D9",
                borderColor: "rgba(133, 77, 14, 0.35)",
                color: "#854D0E",
              }}
            >
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {safetyProblems.length} safety {safetyProblems.length === 1 ? "check" : "checks"}
            </span>
          )}
        </div>
      )}

      {/* Safety warnings list if any */}
      {!review.hasReply && safetyProblems.length > 0 && (
        <div
          className="rounded-lg border p-3"
          style={{
            background: "#FBF3D9",
            borderColor: "rgba(133, 77, 14, 0.35)",
            color: "#854D0E",
          }}
          role="status"
        >
          <p className="rd-kicker mb-1" style={{ color: "#854D0E" }}>
            Draft safety checks
          </p>
          <ul className="list-disc space-y-1 pl-4 text-xs text-[#374151]">
            {safetyProblems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Brand-voice warning: never blocks copying or recording */}
      {!review.hasReply && bannedHits.length > 0 && (
        <div
          className="rounded-lg border p-3"
          style={{
            background: "#FBF3D9",
            borderColor: "rgba(133, 77, 14, 0.35)",
            color: "#854D0E",
          }}
          role="status"
        >
          <p className="rd-kicker mb-1" style={{ color: "#854D0E" }}>
            Brand voice
          </p>
          <p className="text-xs text-[#374151]">
            Brand voice: avoid using{" "}
            <span className="font-semibold">{bannedHits.map((hit) => `“${hit}”`).join(", ")}</span>.
            This is a warning only; you can still copy and record the reply.
          </p>
        </div>
      )}

      {/* Composer with blur boundary snapshot */}
      <div
        onBlurCapture={(e) => {
          if (
            !review.hasReply &&
            e.target instanceof HTMLTextAreaElement &&
            draftEdit !== originalDraft &&
            draftEdit.trim()
          ) {
            onSnapshotHistory(draftEdit);
          }
        }}
      >
        <ReplyComposer
          draft={originalDraft}
          translation={triage.draftTranslation}
          languageUsed={triage.languageUsed}
          value={draftEdit}
          onChange={onDraftChange}
          signOff={business?.signOff}
          ownerLanguage={business?.ownerLanguage}
          editable={!review.hasReply}
        />
      </div>

      {/* Diff / revert bar + saved versions */}
      {!review.hasReply && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-base-300 bg-base-200 px-3 py-2">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`badge badge-sm font-mono ${
                isEdited ? "badge-warning" : "badge-ghost"
              }`}
            >
              {isEdited ? "Edited from AI draft" : "Original AI draft"}
            </span>
            {isEdited && (
              <button
                type="button"
                className="btn btn-ghost btn-xs rd-mono gap-1"
                onClick={handleResetOriginal}
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                Reset to original
              </button>
            )}
          </div>

          {draftHistory.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rd-mono text-[11px]">Saved:</span>
              {draftHistory.map((version, i) => (
                <button
                  key={`${i}-${version.slice(0, 16)}`}
                  type="button"
                  className="btn btn-outline btn-xs rd-mono"
                  onClick={() => handleRevertVersion(version)}
                  title="Revert to this saved version"
                >
                  v{i + 1}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {!review.hasReply && <ReplyTemplates onInsert={handleInsertTemplate} />}

      {/* Primary + secondary actions */}
      <div className="flex flex-wrap items-center gap-2.5 border-t border-base-300 pt-3">
        {!review.hasReply ? (
          <>
            <button
              type="button"
              className="btn btn-primary gap-1.5"
              onClick={handleCopyAndRecord}
              disabled={!activeDraft.trim()}
            >
              <Copy className="h-4 w-4" aria-hidden="true" />
              Copy &amp; Mark Recorded
            </button>
            <button
              type="button"
              className="btn btn-outline btn-sm rd-mono"
              onClick={() =>
                onCopy(formatReplyForCopy(activeDraft, business), "Draft copied to clipboard.")
              }
              disabled={!activeDraft.trim()}
            >
              Copy draft
            </button>
            <div className="w-full sm:w-auto">
              <CopyReviewAndReply
                review={review}
                draft={activeDraft}
                signOff={business?.signOff}
                onCopied={() => onCopy("", "Reviewer + reply copied to clipboard.")}
              />
            </div>
            <button type="button" className="btn btn-outline btn-sm" onClick={onDismiss}>
              Dismiss
            </button>
          </>
        ) : (
          <>
            <span className="badge badge-soft badge-success font-mono">
              {review.replyMode === "sent" ? "Sent via Google API" : "Recorded in your workspace"}
            </span>
            <button type="button" className="btn btn-outline btn-sm" onClick={onUndo}>
              Undo
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm rd-mono"
              onClick={() => onCopy(review.replyText ?? "", "Reply copied to clipboard.")}
            >
              Copy reply
            </button>
          </>
        )}
      </div>
    </div>
  );
}
