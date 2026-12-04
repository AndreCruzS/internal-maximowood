import { NextResponse, type NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { briefFor, loadToolRequest } from "@/server/toolRequests";

export const dynamic = "force-dynamic";

/** The build brief (Markdown) for Claude Code. ?download=1 saves it as BRIEF.md. Admins only. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const check = await requireAdmin();
  if (!check.ok) return NextResponse.json({ error: check.error }, { status: check.status });
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: "Server is missing SUPABASE_SERVICE_ROLE_KEY" }, { status: 500 });
  const loaded = await loadToolRequest(admin, id);
  if (!loaded) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const download = request.nextUrl.searchParams.get("download") === "1";
  return new NextResponse(briefFor(loaded, request.nextUrl.origin), {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Cache-Control": "no-store",
      ...(download ? { "Content-Disposition": 'attachment; filename="BRIEF.md"' } : {}),
    },
  });
}
