/**
 * brand-voice.ts, owner-defined wording rules layered over the frozen engine.
 * Pure helpers shared by the settings form, the draft editor and unit tests.
 * Never touches prompts.ts or policy.ts.
 */

export const MAX_BANNED_PHRASES = 20;
export const MAX_PHRASE_LENGTH = 60;

/**
 * Normalize a typed or stored "never say" list into a clean array.
 * Accepts newline/comma separated text, a string array, or a JSON array string.
 */
export function parseBannedPhrases(input: string | readonly string[] | null | undefined): string[] {
  if (input === null || input === undefined) return [];
  let parts: readonly string[];
  if (typeof input === "string") {
    const trimmed = input.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith("[")) {
      try {
        const parsed: unknown = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          parts = parsed.map((item) => String(item ?? ""));
        } else {
          parts = [trimmed];
        }
      } catch {
        parts = trimmed.split(/[\n,]+/);
      }
    } else {
      parts = trimmed.split(/[\n,]+/);
    }
  } else {
    parts = input;
  }

  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of parts) {
    const phrase = String(part ?? "")
      .trim()
      .replace(/\s+/g, " ")
      .slice(0, MAX_PHRASE_LENGTH);
    if (!phrase) continue;
    const key = phrase.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(phrase);
    if (out.length >= MAX_BANNED_PHRASES) break;
  }
  return out;
}

/** Case-insensitive banned phrases found in a draft. Empty array means clean. */
export function findBannedPhrases(
  text: string | null | undefined,
  phrases: readonly string[] | null | undefined,
): string[] {
  if (!text || !phrases || phrases.length === 0) return [];
  const haystack = text.toLowerCase();
  const hits: string[] = [];
  for (const phrase of phrases) {
    const needle = String(phrase ?? "")
      .trim()
      .toLowerCase();
    if (!needle) continue;
    if (haystack.includes(needle) && !hits.some((hit) => hit.toLowerCase() === needle)) {
      hits.push(String(phrase).trim());
    }
  }
  return hits;
}
