import type { SupabaseClient } from "@supabase/supabase-js";
import type { LinkRow } from "@/components/resources/ResourceList";
import { selectCompat } from "@/server/compat";

export const LINK_COLUMNS = "id, title, url, description, kind, language, company_id, department_id, visibility, pinned, sort, owner_id, reviewed_at";
/** With uploaded HTML tools (0046). */
const LINK_COLUMNS_HTML = `${LINK_COLUMNS}, html_path`;

/** Links (RLS hides department-only ones from other departments) and their owners' names. */
export async function loadLinks(supabase: SupabaseClient, department?: string) {
  const select = (cols: string) => {
    const q = supabase.from("links").select(cols);
    return department ? q.eq("department_id", department) : q;
  };
  const [links, people] = await Promise.all([
    selectCompat(cols => select(cols), LINK_COLUMNS_HTML, LINK_COLUMNS),
    supabase.from("people").select("user_id, full_name").not("user_id", "is", null),
  ]);
  return {
    links: (links.data as unknown as LinkRow[] | null) ?? [],
    owners: Object.fromEntries(((people.data as { user_id: string; full_name: string }[] | null) ?? []).map(p => [p.user_id, p.full_name])),
  };
}
