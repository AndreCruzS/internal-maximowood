import { notFound, redirect } from "next/navigation";
import { getSupabaseServer } from "@/lib/supabase/server";
import { getLocale } from "@/lib/i18n/server";
import { loadFeed } from "@/server/news";
import NewsDetail from "@/components/news/NewsDetail";

export const dynamic = "force-dynamic";

export default async function NewsPost({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await getSupabaseServer();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) redirect("/login");
  // The reader's language version of the post, whichever version the link points to.
  const feed = await loadFeed(supabase, user.id, id, await getLocale());
  const post = feed.news[0];
  if (!post) notFound();
  // Who has confirmed: a person once, in whichever language they read it.
  const { data } = await supabase.from("news_reads").select("user_id, read_at").in("news_id", feed.versionIds).order("read_at");
  const seen = new Set<string>();
  const reads = ((data as { user_id: string; read_at: string }[] | null) ?? []).filter(r => !seen.has(r.user_id) && !!seen.add(r.user_id));
  return (
    <NewsDetail
      post={post}
      versionIds={feed.versionIds}
      people={feed.people}
      confirmed={feed.confirmedIds.includes(post.id)}
      reactions={feed.reactions}
      comments={feed.comments}
      commentsOn={feed.commentsOn}
      reads={reads}
    />
  );
}
