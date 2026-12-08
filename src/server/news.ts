import type { SupabaseClient } from "@supabase/supabase-js";
import { selectCompat } from "@/server/compat";
import { inLanguage, ontoShownVersion, readAcrossLanguages } from "@/lib/i18n/translations";
import { NEWS_COLUMNS, NEWS_FEED_COLUMNS, type NewsItem } from "@/server/intranet";
import type { Comment, FeedPerson, Reaction } from "@/components/news/FeedPost";

/**
 * Posts (all, or one) plus what the feed shows around them: who wrote them, reactions, comments, and what you've
 * confirmed. A post written in several languages is one post: for one post's page (`onlyId`) you get the version in
 * `locale` (whichever version the link pointed to), and reactions, comments and reads from every version.
 */
export async function loadFeed(supabase: SupabaseClient, userId: string, onlyId?: string, locale = "en") {
  const select = (q: (cols: string) => PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>) =>
    selectCompat(q, NEWS_FEED_COLUMNS, NEWS_COLUMNS);
  const news = await select(cols => {
    const q = supabase.from("news").select(cols);
    return onlyId ? q.eq("id", onlyId) : q.order("published_at", { ascending: false }).limit(200);
  });
  let posts = (news.data as unknown as NewsItem[] | null) ?? [];
  // One post's page: all its language versions, showing the reader's.
  let versions = posts;
  const key = onlyId ? posts[0]?.translation_key : null;
  if (key) {
    const all = await select(cols => supabase.from("news").select(cols).eq("translation_key", key));
    versions = (all.data as unknown as NewsItem[] | null) ?? posts;
    posts = inLanguage(versions, locale).slice(0, 1);
  }
  const ids = versions.map(n => n.id);
  const none = { data: [], error: null };
  const [reads, people, positions, reactions, comments] = await Promise.all([
    supabase.from("news_reads").select("news_id").eq("user_id", userId),
    supabase.from("people").select("id, user_id, full_name, photo_url").not("user_id", "is", null),
    supabase.from("positions").select("person_id, department_id").order("sort"),
    ids.length ? supabase.from("news_reactions").select("news_id, user_id, emoji").in("news_id", ids) : Promise.resolve(none),
    // Before migration 0023 there's no comments table: commentsOn is false.
    ids.length ? supabase.from("news_comments").select("id, news_id, user_id, body, created_at").in("news_id", ids).order("created_at") : Promise.resolve(none),
  ]);
  // A person's color is their first position's department.
  const deptOf: Record<string, string | null> = {};
  for (const p of (positions.data as { person_id: string; department_id: string | null }[] | null) ?? []) if (!(p.person_id in deptOf)) deptOf[p.person_id] = p.department_id;
  const map: Record<string, FeedPerson> = {};
  for (const p of (people.data as { id: string; user_id: string; full_name: string; photo_url: string | null }[] | null) ?? []) {
    map[p.user_id] = { name: p.full_name, photo_url: p.photo_url, person_id: p.id, department_id: deptOf[p.id] ?? null };
  }
  let rx = (reactions.data as Reaction[] | null) ?? [];
  let cm = (comments.data as Comment[] | null) ?? [];
  // The feed moves them onto the version each reader sees (NewsList); one post's page does it here.
  if (key) {
    rx = ontoShownVersion(rx, posts, versions, r => `${r.user_id} ${r.emoji}`);
    cm = ontoShownVersion(cm, posts, versions);
  }
  return {
    news: posts,
    /** For one post's page: the ids of all its language versions. */
    versionIds: ids,
    error: news.error?.message ?? null,
    confirmedIds: [...readAcrossLanguages(versions, ((reads.data as { news_id: string }[] | null) ?? []).map(r => r.news_id))],
    people: map,
    reactions: rx,
    comments: cm,
    commentsOn: !comments.error,
  };
}
