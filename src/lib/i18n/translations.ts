/**
 * Content written in several languages shares a `translation_key` (FAQs: 0053, news: 0054). Keep one
 * version per key: the reader's language, else Portuguese, English, Spanish. Items without a key all stay.
 */
export function inLanguage<T extends { language?: string | null; translation_key?: string | null }>(items: T[], locale: string): T[] {
  const order = [locale, "pt", "en", "es"];
  const rank = (x: T) => {
    const i = order.indexOf(x.language ?? "");
    return i < 0 ? order.length : i;
  };
  const best = new Map<string, T>();
  for (const x of items) {
    if (!x.translation_key) continue;
    const cur = best.get(x.translation_key);
    if (!cur || rank(x) < rank(cur)) best.set(x.translation_key, x);
  }
  return items.filter(x => !x.translation_key || best.get(x.translation_key) === x);
}

/** A post written in several languages is one post: confirming any version confirms them all. */
export function readAcrossLanguages(items: { id: string; translation_key?: string | null }[], readIds: Iterable<string>): Set<string> {
  const read = new Set(readIds);
  const readKeys = new Set(items.filter(x => x.translation_key && read.has(x.id)).map(x => x.translation_key));
  for (const x of items) if (x.translation_key && readKeys.has(x.translation_key)) read.add(x.id);
  return read;
}

/** How many posts (not language versions) are still unread. */
export function countUnread(items: { id: string; translation_key?: string | null }[], readIds: Iterable<string>): number {
  const read = readAcrossLanguages(items, readIds);
  return new Set(items.filter(x => !read.has(x.id)).map(x => x.translation_key || x.id)).size;
}

type Versioned = { id: string; translation_key?: string | null };

/** Every version's id for each post id (a post without a key is its own group). */
export function versionIds(items: Versioned[]): Map<string, string[]> {
  const byKey = new Map<string, string[]>();
  for (const x of items) if (x.translation_key) (byKey.get(x.translation_key) ?? byKey.set(x.translation_key, []).get(x.translation_key)!).push(x.id);
  return new Map(items.map(x => [x.id, x.translation_key ? byKey.get(x.translation_key)! : [x.id]]));
}

/**
 * Reactions, comments or reads left on any language version, moved onto the version the reader sees, so a post
 * in three languages has one conversation. `dedupe` keeps one row per key per post (e.g. a person's 👍 given on
 * two versions counts once).
 */
export function ontoShownVersion<T extends { news_id: string }>(
  rows: T[], shown: Versioned[], all: Versioned[], dedupe?: (r: T) => string,
): T[] {
  const shownByKey = new Map(shown.filter(x => x.translation_key).map(x => [x.translation_key!, x.id]));
  const keyOf = new Map(all.map(x => [x.id, x.translation_key ?? null]));
  const seen = new Set<string>();
  const out: T[] = [];
  for (const r of rows) {
    const key = keyOf.get(r.news_id);
    const news_id = (key && shownByKey.get(key)) || r.news_id;
    if (dedupe) {
      const k = `${news_id}\u0000${dedupe(r)}`;
      if (seen.has(k)) continue;
      seen.add(k);
    }
    out.push(news_id === r.news_id ? r : { ...r, news_id });
  }
  return out;
}
