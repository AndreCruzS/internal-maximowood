import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { LOCALES, type Locale } from "@/lib/i18n/locale";
import { claude } from "@/server/claude";

/**
 * Every FAQ in every language (0056). When a question is saved in one language, Claude writes the other
 * versions under the same translation_key. A version Claude wrote (auto_translated) is rewritten when the
 * original changes; one a person edited is theirs and is left alone. The nightly job fills in what's missing.
 */

type FaqRow = {
  id: string; department_id: string | null; question: string; answer: string; language: string | null; sort: number;
  translation_key: string | null; auto_translated: boolean;
};

const LANGUAGE_NAMES: Record<Locale, string> = {
  pt: "Brazilian Portuguese", en: "American English", es: "Latin American Spanish",
};

const Version = z.object({
  question: z.string().describe("The question, translated."),
  answer: z.string().describe("The answer, translated, keeping its line breaks, numbering and lists."),
});
const Translation = z.object({
  source_language: z.enum(["pt", "en", "es"]).describe("The language the question is written in."),
  pt: Version.nullable().describe("Brazilian Portuguese version, or null if not asked for."),
  en: Version.nullable().describe("American English version, or null if not asked for."),
  es: Version.nullable().describe("Latin American Spanish version, or null if not asked for."),
});

const SYSTEM = `You translate the FAQ of GMX Group's intranet (a wood and lumber group: Maximo, Lumber Plus, US4, Builder Express, Global LBM; offices in Curitiba, Brazil and Florida/Texas, USA).
Translate faithfully and naturally, as a native speaker on the team would write it: same meaning, same level of detail, nothing added or left out.
- Keep the tone of the original. Portuguese uses "você", Spanish uses "tú".
- Keep line breaks, numbered steps, bullets and blank lines exactly as in the original.
- Do not translate: company, product and brand names; people's names; email addresses; URLs; codes such as W2, OFAC, SKU; tool names that are product names (Ramp, Rippling, HubSpot, Gmail, Google).
- Labels of the intranet's own buttons and pages in quotes: translate them as the intranet shows them in that language (e.g. "Help & FAQ" = "Ajuda e FAQ" = "Ayuda y FAQ", "My profile" = "Meu perfil" = "Mi perfil", "Requests" = "Solicitações" = "Solicitudes").
- US terms stay recognisable: in Portuguese/Spanish write "EUA"/"EE. UU." for USA.`;

/** Claude reads which language the question is in and writes the other two. */
async function translate(question: string, answer: string) {
  const { client, model } = await claude();
  const stream = client.messages.stream({
    model,
    max_tokens: 16000,
    output_config: { format: zodOutputFormat(Translation) },
    system: SYSTEM,
    messages: [{
      role: "user",
      content: `Say which of ${LOCALES.map(l => `${LANGUAGE_NAMES[l]} (${l})`).join(", ")} this FAQ is written in, and translate it into the other two. Leave its own language null.\n\n<question>\n${question}\n</question>\n<answer>\n${answer}\n</answer>`,
    }],
  });
  const message = await stream.finalMessage();
  if (message.stop_reason === "refusal") throw new Error("The question couldn't be translated.");
  if (!message.parsed_output) throw new Error("The translation came back empty.");
  return message.parsed_output;
}

/**
 * Write the other language versions of a question from this one (`id`, just saved by a person).
 * `onlyMissing`: leave existing Claude-written versions as they are (the nightly fill-in).
 * Uses the caller's client, so it can only write FAQs the caller may edit. Returns the languages written.
 */
export async function translateFaq(db: SupabaseClient, id: string, opts: { onlyMissing?: boolean } = {}): Promise<Locale[]> {
  const { data: src, error } = await db.from("faqs").select("*").eq("id", id).single();
  if (error || !src) throw new Error(error?.message ?? "FAQ not found");
  const source = src as FaqRow;
  const key = source.translation_key ?? `faq.${source.id}`;
  const { data: all } = await db.from("faqs").select("*").eq("translation_key", key);
  const versions = ((all ?? []) as FaqRow[]).filter(v => v.id !== source.id);
  const byLang = new Map(versions.map(v => [v.language, v]));

  const isTarget = (l: Locale) => {
    const v = byLang.get(l);
    return !v || (v.auto_translated && !opts.onlyMissing);
  };
  // Nothing to write (every other version is a person's own): just make sure this one is keyed and theirs.
  const stored = (LOCALES as readonly string[]).includes(source.language ?? "") ? (source.language as Locale) : null;
  if (stored && !LOCALES.some(l => l !== stored && isTarget(l))) {
    if (!source.translation_key || source.auto_translated) await db.from("faqs").update({ translation_key: key, auto_translated: false }).eq("id", source.id);
    return [];
  }

  // The language comes from the text, not the form (someone may write Portuguese with "English" selected).
  const out = await translate(source.question, source.answer);
  const lang = out.source_language;
  if (versions.some(v => v.language === lang)) {
    throw new Error(`This question is written in ${LANGUAGE_NAMES[lang]}, but it already has a ${LANGUAGE_NAMES[lang]} version.`);
  }
  const targets = LOCALES.filter(l => l !== lang && isTarget(l));
  // The version a person wrote: keyed, with its language, and no longer "Claude's".
  const own = await db.from("faqs").update({ translation_key: key, language: lang, auto_translated: false }).eq("id", source.id);
  if (own.error) throw new Error(own.error.message);

  const written: Locale[] = [];
  for (const l of targets) {
    const t = out[l];
    if (!t?.question.trim()) continue;
    const row = { question: t.question.trim(), answer: t.answer.trim(), department_id: source.department_id, sort: source.sort };
    const existing = byLang.get(l);
    const res = existing
      ? await db.from("faqs").update({ ...row, auto_translated: true }).eq("id", existing.id)
      : await db.from("faqs").insert({ ...row, language: l, translation_key: key, auto_translated: true });
    if (res.error) throw new Error(res.error.message);
    written.push(l);
  }
  return written;
}

/** Nightly: every question still missing a language gets it, from a version a person wrote. At most `limit` questions per run. */
export async function fillMissingTranslations(db: SupabaseClient, limit = 25): Promise<{ translated: number; failed: string[] }> {
  const { data, error } = await db.from("faqs").select("*").order("created_at");
  if (error) throw new Error(error.message);
  const groups = new Map<string, FaqRow[]>();
  for (const f of (data ?? []) as FaqRow[]) {
    const k = f.translation_key ?? `faq.${f.id}`;
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(f);
  }
  let translated = 0;
  const failed: string[] = [];
  for (const versions of groups.values()) {
    const langs = new Set(versions.map(v => v.language));
    if (LOCALES.every(l => langs.has(l))) continue;
    if (translated + failed.length >= limit) break;
    const source = versions.find(v => !v.auto_translated) ?? versions[0];
    try {
      await translateFaq(db, source.id, { onlyMissing: true });
      translated++;
    } catch (e) {
      failed.push(`${source.question.slice(0, 60)}: ${e instanceof Error ? e.message : e}`);
    }
  }
  return { translated, failed };
}
