import { describe, expect, it } from "vitest";
import { inMyLanguage, type Faq } from "./FaqList";

const f = (id: string, language: string | null, translation_key: string | null = null): Faq => ({ id, department_id: null, question: id, answer: "", language, sort: 0, translation_key });

describe("inMyLanguage", () => {
  const faqs = [f("a-pt", "pt", "a"), f("a-en", "en", "a"), f("a-es", "es", "a"), f("b-en", "en", "b"), f("loose", "es")];
  it("keeps one version per question, in the reader's language", () => {
    expect(inMyLanguage(faqs, "es").map(x => x.id)).toEqual(["a-es", "b-en", "loose"]);
    expect(inMyLanguage(faqs, "en").map(x => x.id)).toEqual(["a-en", "b-en", "loose"]);
  });
  it("falls back to Portuguese, then English", () => {
    expect(inMyLanguage([f("a-en", "en", "a"), f("a-pt", "pt", "a")], "fr").map(x => x.id)).toEqual(["a-pt"]);
  });
});
