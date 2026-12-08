import { describe, expect, it } from "vitest";
import { countUnread, ontoShownVersion, readAcrossLanguages, versionIds } from "./translations";

const welcome = [
  { id: "pt", translation_key: "welcome" },
  { id: "en", translation_key: "welcome" },
  { id: "es", translation_key: "welcome" },
];

describe("must-reads in several languages", () => {
  it("counts a post once, not once per language", () => {
    expect(countUnread(welcome, [])).toBe(1);
  });
  it("confirming one language confirms them all", () => {
    expect(countUnread(welcome, ["en"])).toBe(0);
    expect([...readAcrossLanguages(welcome, ["en"])].sort()).toEqual(["en", "es", "pt"]);
  });
  it("posts without a key count on their own", () => {
    expect(countUnread([...welcome, { id: "a" }, { id: "b", translation_key: null }], ["pt", "a"])).toBe(1);
  });
});

describe("one conversation per post", () => {
  const all = [...welcome, { id: "solo" }];
  it("moves reactions and comments onto the version the reader sees", () => {
    const rows = [
      { news_id: "pt", user_id: "u1", emoji: "👍" },
      { news_id: "en", user_id: "u2", emoji: "👍" },
      { news_id: "es", user_id: "u1", emoji: "👍" }, // same person, same emoji, other version: once
      { news_id: "solo", user_id: "u1", emoji: "🎉" },
    ];
    const shown = [{ id: "en", translation_key: "welcome" }, { id: "solo" }];
    expect(ontoShownVersion(rows, shown, all, r => `${r.user_id}${r.emoji}`)).toEqual([
      { news_id: "en", user_id: "u1", emoji: "👍" },
      { news_id: "en", user_id: "u2", emoji: "👍" },
      { news_id: "solo", user_id: "u1", emoji: "🎉" },
    ]);
  });
  it("lists every version's id", () => {
    const ids = versionIds(all);
    expect(ids.get("en")).toEqual(["pt", "en", "es"]);
    expect(ids.get("solo")).toEqual(["solo"]);
  });
});
