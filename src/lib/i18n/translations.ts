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
