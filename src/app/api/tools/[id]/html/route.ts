import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseServer } from "@/lib/supabase/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { HTML_TOOL_BUCKET, SANDBOX, cleanToolData, injectToolShim } from "@/lib/htmlTools";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * An uploaded HTML tool, for the iframe on /departments/<dept>/tools/<id>. RLS on links decides who
 * may open it (department-only tools stay in the department).
 *
 * The CSP sandbox gives the page an opaque origin even if it's opened on its own: it can't read the
 * intranet's cookies or storage, and its requests to the intranet carry no session. What it keeps in
 * localStorage comes back through the injected script (see lib/htmlTools.ts).
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const supabase = await getSupabaseServer();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data: link } = await supabase.from("links").select("id, html_path").eq("id", id).maybeSingle();
  const path = (link as { html_path: string | null } | null)?.html_path;
  if (!path) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: "Server is missing SUPABASE_SERVICE_ROLE_KEY" }, { status: 500 });
  const [file, saved] = await Promise.all([
    admin.storage.from(HTML_TOOL_BUCKET).download(path),
    supabase.from("tool_storage").select("data").eq("link_id", id).eq("user_id", user.id).maybeSingle(),
  ]);
  if (file.error || !file.data) return NextResponse.json({ error: "The tool's file is missing. Upload it again." }, { status: 404 });

  const html = injectToolShim(await file.data.text(), cleanToolData((saved.data as { data: unknown } | null)?.data) ?? {}, request.nextUrl.origin);
  return new NextResponse(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": `sandbox ${SANDBOX}; frame-ancestors 'self'`,
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Cache-Control": "private, no-store",
    },
  });
}
