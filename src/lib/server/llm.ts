import ZAI from "z-ai-web-dev-sdk";
import { provider } from "@/lib/server/env";
import { TONES, type BusinessProfile, type Tone, type TriageResult } from "@/lib/engine/prompts";

const LLM_TIMEOUT_MS = 20_000;
const RETRY_MAX_ATTEMPTS = 3;
const RETRY_BASE_DELAY_MS = 500;

const TRANSIENT_NET_CODES = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "ENOTFOUND",
  "EAI_AGAIN",
  "ETIMEDOUT",
  "EPIPE",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
  "UND_ERR_SOCKET",
]);

function extractBlock(source: string, tag: string): string | null {
  const match = source.match(new RegExp(`<${tag}>\\s*([\\s\\S]*?)\\s*</${tag}>`, "i"));
  return match ? match[1] : null;
}

function extractField(block: string | null, key: string): string | undefined {
  if (!block) return undefined;
  const match = block.match(new RegExp(`^${key}:\\s*(.*)$`, "im"));
  const value = match?.[1]?.trim();
  return value ? value : undefined;
}

function extractReviewText(user: string): string {
  const reviewBlock = extractBlock(user, "review");
  if (!reviewBlock) return user;
  const textMatch = reviewBlock.match(/^text:\s*([\s\S]*)$/im);
  return textMatch ? textMatch[1].trim() : reviewBlock;
}

function resolveSignOff(
  businessBlock: string | null,
  profile?: Partial<BusinessProfile>,
): string {
  const optSignOff = profile?.sign_off?.trim();
  if (optSignOff) return optSignOff;

  const optOwner = profile?.owner_name?.trim();
  const optBusiness = profile?.business_name?.trim();
  const parsedOwner = extractField(businessBlock, "owner_name");
  const parsedBusiness = extractField(businessBlock, "name");

  if (optOwner || optBusiness) {
    return `${optOwner || parsedOwner || "The Owner"}, ${optBusiness || parsedBusiness || "Your Business"}`;
  }

  const parsedSignOff = extractField(businessBlock, "sign_off");
  if (parsedSignOff) return parsedSignOff;

  if (parsedOwner || parsedBusiness) {
    return `${parsedOwner || "The Owner"}, ${parsedBusiness || "Your Business"}`;
  }
  return "The Owner, Your Business";
}

function resolveTone(settingsBlock: string | null, override?: Tone): Tone {
  if (override && TONES.includes(override)) return override;
  const parsed = extractField(settingsBlock, "tone")?.toLowerCase();
  if (parsed && (TONES as readonly string[]).includes(parsed)) return parsed as Tone;
  return "warm";
}

/** Rough language tag for mock mode so the desk filters behave like live triage. */
function detectMockLanguage(text: string): string {
  if (/[\u0600-\u06FF]/.test(text)) {
    return /[\u0679\u0688\u0691\u06BA\u06BE\u06D2\u06D3]/.test(text) ? "Urdu" : "Arabic";
  }
  if (
    /\b(khana|tha|thi|bahut|bohat|accha|acha|lekin|mila|mujhe|nahi|kya|hai|aur|bura|thanda|tabiyat|kharab|hamari|meri|aap|shukriya|afsos|mein|hain)\b/i.test(
      text,
    )
  ) {
    return "Roman Urdu";
  }
  return "English";
}

function draftByTone(
  sentiment: "positive" | "negative" | "mixed",
  tone: Tone,
  signOff: string,
): string {
  const drafts: Record<"positive" | "negative" | "mixed", Record<Tone, string>> = {
    positive: {
      warm: `Thank you so much for the kind words! It means a lot to our team, and we look forward to welcoming you back soon. ${signOff}`,
      formal: `Thank you for your generous feedback. We are pleased that you had a positive experience and look forward to serving you again. ${signOff}`,
      apologetic: `Thank you for sharing your kind review. We are glad everything went smoothly for you and hope to welcome you back soon. ${signOff}`,
    },
    negative: {
      warm: `I am really sorry your visit did not go the way it should have. We are looking into what happened so we can do better next time, and you are welcome to contact us directly. ${signOff}`,
      formal: `We regret that your experience fell short of expectations. We are reviewing this matter with our team and invite you to contact us directly so we can follow up. ${signOff}`,
      apologetic: `We sincerely apologize for the frustrating experience you had. This is not the standard we aim for, and we are addressing it with our team right away. Please contact us directly so we can follow up. ${signOff}`,
    },
    mixed: {
      warm: `Thanks for taking the time to share how your visit went. We appreciate the honest notes and are working on the parts that missed the mark. ${signOff}`,
      formal: `Thank you for sharing your balanced feedback. We appreciate both your positive remarks and your notes on where we can improve. ${signOff}`,
      apologetic: `Thank you for your honest feedback, and we apologize for the parts of your visit that fell short. We are working to improve those areas for your next visit. ${signOff}`,
    },
  };
  return drafts[sentiment][tone];
}

export function mockResponse(
  user: string,
  opts?: { profile?: Partial<BusinessProfile>; tone?: Tone },
): string {
  const businessBlock = extractBlock(user, "business");
  const settingsBlock = extractBlock(user, "settings");
  const reviewText = extractReviewText(user);
  const signOff = resolveSignOff(businessBlock, opts?.profile);
  const tone = resolveTone(settingsBlock, opts?.tone);
  const reviewLanguage = detectMockLanguage(reviewText);

  let result: TriageResult;
  if (/health|doctor|sick|legal|sue/i.test(reviewText)) {
    result = {
      action: "hold",
      sentiment: "negative",
      flags: ["health"],
      reason: "Needs owner review.",
      review_language: reviewLanguage,
      language_used: "none",
      draft_reply: null,
      review_translation: null,
      draft_translation: null,
      report_note: null,
      owner_checklist: ["Verify claim"],
    };
  } else if (/spam|fake|scam|http/i.test(reviewText)) {
    result = {
      action: "report",
      sentiment: "negative",
      flags: ["spam"],
      reason: "Appears to be spam.",
      review_language: reviewLanguage,
      language_used: "none",
      draft_reply: null,
      review_translation: null,
      draft_translation: null,
      report_note: "Consider reporting.",
      owner_checklist: ["Verify spam"],
    };
  } else if (/great|amazing|excellent|love|best|wonderful|thank|good/i.test(reviewText)) {
    result = {
      action: "reply",
      sentiment: "positive",
      flags: [],
      reason: "Positive feedback.",
      review_language: reviewLanguage,
      language_used: "English",
      draft_reply: draftByTone("positive", tone, signOff),
      review_translation: null,
      draft_translation: null,
      report_note: null,
      owner_checklist: [],
    };
  } else if (/cold|late|slow|bad|terrible|worst|wait|poor/i.test(reviewText)) {
    result = {
      action: "reply",
      sentiment: "negative",
      flags: [],
      reason: "Genuine complaint.",
      review_language: reviewLanguage,
      language_used: "English",
      draft_reply: draftByTone("negative", tone, signOff),
      review_translation: null,
      draft_translation: null,
      report_note: null,
      owner_checklist: [],
    };
  } else {
    result = {
      action: "reply",
      sentiment: "mixed",
      flags: [],
      reason: "Mixed feedback.",
      review_language: reviewLanguage,
      language_used: "English",
      draft_reply: draftByTone("mixed", tone, signOff),
      review_translation: null,
      draft_translation: null,
      report_note: null,
      owner_checklist: [],
    };
  }
  return JSON.stringify(result);
}

function extractHttpStatus(err: unknown): number | undefined {
  if (!err || typeof err !== "object") return undefined;
  const obj = err as { status?: unknown; statusCode?: unknown; message?: unknown };
  if (typeof obj.status === "number") return obj.status;
  if (typeof obj.statusCode === "number") return obj.statusCode;
  if (typeof obj.message === "string") {
    const match = obj.message.match(/\bstatus\s+(\d{3})\b/i);
    if (match) return Number(match[1]);
  }
  return undefined;
}

function isTransientError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;

  const msg = err.message;
  if (
    msg.includes("Model provider not configured") ||
    msg.includes(".z-ai-config") ||
    msg.includes("Configuration file")
  ) {
    return false;
  }

  if (err.name === "TimeoutError" || err.name === "AbortError") return true;

  const status = extractHttpStatus(err);
  if (status !== undefined) {
    return status === 408 || status === 429 || (status >= 500 && status <= 599);
  }

  const errWithCode = err as Error & { code?: unknown; cause?: unknown };
  const code =
    typeof errWithCode.code === "string"
      ? errWithCode.code
      : errWithCode.cause && typeof errWithCode.cause === "object"
        ? (errWithCode.cause as { code?: unknown }).code
        : undefined;
  if (typeof code === "string" && TRANSIENT_NET_CODES.has(code)) return true;

  if (err instanceof TypeError && /fetch failed|network/i.test(msg)) return true;
  if (/\b(timed out|timeout|econnreset|etimedout)\b/i.test(msg)) return true;

  return false;
}

export async function callModel(system: string, user: string): Promise<string> {
  if (provider() === "mock") return mockResponse(user);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LLM_TIMEOUT_MS);

  try {
    const zai = await ZAI.create();
    const requestPromise = zai.chat.completions.create({
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    });
    // z-ai-web-dev-sdk does not forward an AbortSignal to fetch, so race against abort.
    const abortPromise = new Promise<never>((_, reject) => {
      const onAbort = () => {
        const timeoutErr = new Error(
          `Model request timed out after ${LLM_TIMEOUT_MS}ms`,
        ) as Error & { status?: number };
        timeoutErr.name = "TimeoutError";
        timeoutErr.status = 408;
        reject(timeoutErr);
      };
      if (controller.signal.aborted) onAbort();
      else controller.signal.addEventListener("abort", onAbort, { once: true });
    });
    requestPromise.catch(() => {});

    const completion = await Promise.race([requestPromise, abortPromise]);
    const content =
      completion?.choices?.[0]?.message?.content ??
      completion?.content ??
      (typeof completion === "string" ? completion : "");
    if (typeof content !== "string" || !content.trim()) throw new Error("model returned no text");
    return content;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes(".z-ai-config") || msg.includes("Configuration file")) {
      throw new Error(
        "Model provider not configured. Set REVIEWDESK_PROVIDER=mock for offline demos, or create a .z-ai-config file. See README.md.",
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < RETRY_MAX_ATTEMPTS; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt === RETRY_MAX_ATTEMPTS - 1 || !isTransientError(err)) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, RETRY_BASE_DELAY_MS * 2 ** attempt));
    }
  }
  throw lastErr;
}
