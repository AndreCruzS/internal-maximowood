/**
 * Ask Maia: shared types and pure helpers (used by the page and by /api/ask-maia).
 * Maia answers only from published intranet content the asking person may read. Conversations live only in the
 * browser tab; the server keeps no copy (see supabase/migrations/0057_ask_maia.sql).
 */

export const ASK_MAIA_MAX_QUESTION = 2000;
export const ASK_MAIA_MAX_TURNS = 8;
export const ASK_MAIA_DAILY_LIMIT_DEFAULT = 40;

export type SourceKind = "faq" | "playbook" | "knowledge" | "link" | "page" | "brand" | "training";
/** `ref` ("S1") is how the answer text points at it inline: [[S1]]. */
export type Source = { ref: string; kind: SourceKind; title: string; href: string };
export type Turn = { role: "user" | "assistant"; text: string };

/** One line of the NDJSON stream sent by /api/ask-maia. */
export type AskMaiaEvent =
  | { type: "searching"; query: string }
  | { type: "answer"; text: string; answered: boolean; sources: Source[] }
  | { type: "error"; code: "refusal" | "too_long" | "failed" };

export const askMaiaEnabled = () => process.env.NEXT_PUBLIC_ASK_MAIA_ENABLED === "1";

// ── Sensitive data: blocked before anything is sent ────────────────────────────────────────────────

function luhn(digits: string) {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return sum % 10 === 0;
}

function validCpf(digits: string) {
  if (!/^\d{11}$/.test(digits) || /^(\d)\1{10}$/.test(digits)) return false;
  const check = (len: number) => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(digits[i]) * (len + 1 - i);
    const r = (sum * 10) % 11;
    return (r === 10 ? 0 : r) === Number(digits[len]);
  };
  return check(9) && check(10);
}

/** "ssn" | "cpf" | "card" when the text contains one, else null. */
export function findSensitive(text: string): "ssn" | "cpf" | "card" | null {
  if (/\b\d{3}-\d{2}-\d{4}\b/.test(text)) return "ssn";
  for (const m of text.matchAll(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g)) {
    if (validCpf(m[0].replace(/\D/g, ""))) return "cpf";
  }
  for (const m of text.matchAll(/\b(?:\d[ -]?){12,18}\d\b/g)) {
    const digits = m[0].replace(/\D/g, "");
    if (digits.length >= 13 && digits.length <= 19 && luhn(digits)) return "card";
  }
  return null;
}

// ── History sent back by the browser (untrusted) ─────────────────────────────────────────────────

/** Last turns only, well-formed: starts with a question, alternates, ends with an answer. */
export function cleanHistory(raw: unknown): Turn[] {
  if (!Array.isArray(raw)) return [];
  const turns = raw
    .filter((t): t is Turn => !!t && (t.role === "user" || t.role === "assistant") && typeof t.text === "string" && t.text.trim() !== "")
    .map(t => ({ role: t.role, text: t.text.slice(0, 4000) }));
  const out: Turn[] = [];
  for (const t of turns) {
    if (out.length === 0 && t.role !== "user") continue;
    if (out.length && out[out.length - 1].role === t.role) out[out.length - 1] = t;
    else out.push(t);
  }
  if (out.length && out[out.length - 1].role === "user") out.pop();
  return out.slice(-ASK_MAIA_MAX_TURNS * 2);
}

// ── Sources ──────────────────────────────────────────────────────────────────────────────────────

/** An https URL, or an in-app path ("/departments/hr/tools/…"); never "//host", "javascript:" or anything else. */
const safeUrl = (url: string | null | undefined) => (url && (/^https:\/\//i.test(url) || /^\/(?![/\\])/.test(url)) ? url : null);

/** Where a source opens: the intranet page for it, or its own https link. Never anything else. */
export function sourceHref(kind: SourceKind, id: string, url: string | null | undefined): string {
  switch (kind) {
    case "faq": return "/help";
    case "playbook": return `/playbooks/${encodeURIComponent(id)}`;
    case "knowledge": return safeUrl(url) ?? "/knowledge";
    case "link": return safeUrl(url) ?? "/departments/hr";
    case "page": return safeUrl(url) ?? "/";
    case "brand": return safeUrl(url) ?? "/";
    case "training": return `/onboarding/learn/${encodeURIComponent(id)}`;
  }
}

/** Which HR team to point to when Maia has no answer. */
export function hrTeamFor(person: { live_country?: string | null; office?: string | null } | null): "br" | "us" {
  if (person?.live_country) return person.live_country === "BR" ? "br" : "us";
  return person?.office === "curitiba" ? "br" : "us";
}

// ── Inline links in answers ──────────────────────────────────────────────────────────────────────

/** The answer may point at a source inline with [[S1]]. */
export const INLINE_REF = /\[\[(S\d{1,3})\]\]/g;

/** Splits an answer into text and source links, for rendering. Unknown refs are dropped. */
export function splitAnswer(text: string, sources: Source[]): Array<string | Source> {
  const byRef = new Map(sources.map(s => [s.ref, s]));
  const out: Array<string | Source> = [];
  let last = 0;
  for (const m of text.matchAll(INLINE_REF)) {
    if (m.index! > last) out.push(text.slice(last, m.index));
    const src = byRef.get(m[1]);
    if (src) out.push(src);
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** The answer as plain text for the history sent back next turn (refs are per turn, so use the titles). */
export const answerAsText = (text: string, sources: Source[]) =>
  splitAnswer(text, sources).map(p => (typeof p === "string" ? p : p.title)).join("");
