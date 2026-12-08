import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

// Claude, faked: reports the language it's told to and "translates" by tagging the text.
const detected = { lang: "pt" as "pt" | "en" | "es" };
vi.mock("@/server/claude", () => ({
  claude: async () => ({
    model: "test",
    client: {
      messages: {
        stream: (req: { messages: { content: string }[] }) => ({
          finalMessage: async () => {
            const text = req.messages[0].content;
            const q = text.match(/<question>\n([\s\S]*?)\n<\/question>/)![1];
            const a = text.match(/<answer>\n([\s\S]*?)\n<\/answer>/)![1];
            const v = (l: string) => (l === detected.lang ? null : { question: `[${l}] ${q}`, answer: `[${l}] ${a}` });
            return { stop_reason: "end_turn", parsed_output: { source_language: detected.lang, pt: v("pt"), en: v("en"), es: v("es") } };
          },
        }),
      },
    },
  }),
}));

const { fillMissingTranslations, translateFaq } = await import("./faqTranslation");

type Row = Record<string, unknown> & { id: string };

/** Just enough of the Supabase query builder for faqTranslation: select/eq/single/order, update/eq, insert. */
function fakeDb(rows: Row[]) {
  let n = 0;
  const from = () => {
    let filters: [string, unknown][] = [];
    let op: { kind: "select" } | { kind: "update"; patch: Record<string, unknown> } = { kind: "select" };
    const match = () => rows.filter(r => filters.every(([k, v]) => r[k] === v));
    const run = () => {
      if (op.kind === "update") { const patch = op.patch; match().forEach(r => Object.assign(r, patch)); return { data: null, error: null }; }
      return { data: match(), error: null };
    };
    const q = {
      select: () => q,
      order: () => q,
      eq: (k: string, v: unknown) => { filters = [...filters, [k, v]]; return q; },
      single: async () => ({ data: match()[0] ?? null, error: match()[0] ? null : { message: "not found" } }),
      update: (patch: Record<string, unknown>) => { op = { kind: "update", patch }; return q; },
      insert: async (r: Record<string, unknown>) => { rows.push({ id: `new${++n}`, ...r }); return { data: null, error: null }; },
      then: (res: (v: unknown) => unknown) => Promise.resolve(run()).then(res),
    };
    return q;
  };
  return { from } as unknown as SupabaseClient;
}

const faq = (r: Partial<Row> & { id: string }): Row => ({
  department_id: "hr", question: "Q", answer: "A", language: "pt", sort: 5, translation_key: null, auto_translated: false, ...r,
});

beforeEach(() => { detected.lang = "pt"; });

describe("translateFaq", () => {
  it("a new question gets the other two languages, same department and order", async () => {
    const rows = [faq({ id: "a", question: "Como peço férias?", answer: "Em Férias." })];
    expect(await translateFaq(fakeDb(rows), "a")).toEqual(["en", "es"]);
    expect(rows.map(r => [r.language, r.translation_key, r.auto_translated, r.department_id, r.sort])).toEqual([
      ["pt", "faq.a", false, "hr", 5], ["en", "faq.a", true, "hr", 5], ["es", "faq.a", true, "hr", 5],
    ]);
    expect(rows[1].question).toBe("[en] Como peço férias?");
  });

  it("editing the original rewrites Claude's versions but never a person's", async () => {
    const rows = [
      faq({ id: "pt", translation_key: "k", question: "Nova pergunta" }),
      faq({ id: "en", translation_key: "k", language: "en", question: "old", auto_translated: true }),
      faq({ id: "es", translation_key: "k", language: "es", question: "Corregida a mano", auto_translated: false }),
    ];
    expect(await translateFaq(fakeDb(rows), "pt")).toEqual(["en"]);
    expect(rows.find(r => r.id === "en")!.question).toBe("[en] Nova pergunta");
    expect(rows.find(r => r.id === "es")!.question).toBe("Corregida a mano");
  });

  it("reads the language from the text, not the form", async () => {
    detected.lang = "en";
    const rows = [faq({ id: "a", language: "pt", question: "How do I book travel?" })];
    expect(await translateFaq(fakeDb(rows), "a")).toEqual(["es", "pt"]);
    expect(rows[0].language).toBe("en");
  });

  it("skips Claude when every other version is a person's", async () => {
    const rows = [
      faq({ id: "pt", translation_key: "k" }),
      faq({ id: "en", translation_key: "k", language: "en" }),
      faq({ id: "es", translation_key: "k", language: "es" }),
    ];
    expect(await translateFaq(fakeDb(rows), "pt")).toEqual([]);
  });

  it("refuses a second version in the same language", async () => {
    detected.lang = "en";
    const rows = [faq({ id: "pt", translation_key: "k", language: "pt", question: "English text" }), faq({ id: "en", translation_key: "k", language: "en" })];
    await expect(translateFaq(fakeDb(rows), "pt")).rejects.toThrow(/already has/);
  });
});

it("fillMissingTranslations completes only questions missing a language", async () => {
  const rows = [
    faq({ id: "done-pt", translation_key: "done" }), faq({ id: "done-en", translation_key: "done", language: "en" }), faq({ id: "done-es", translation_key: "done", language: "es" }),
    faq({ id: "half-pt", translation_key: "half" }), faq({ id: "half-en", translation_key: "half", language: "en", auto_translated: true, question: "keep" }),
  ];
  expect(await fillMissingTranslations(fakeDb(rows))).toEqual({ translated: 1, failed: [] });
  expect(rows.filter(r => r.translation_key === "half").map(r => r.language).sort()).toEqual(["en", "es", "pt"]);
  expect(rows.find(r => r.id === "half-en")!.question).toBe("keep"); // only the missing one is written
});
