import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseServer } from "@/lib/supabase/server";
import { claudeConfigured } from "@/server/claude";
import { translateFaq } from "@/server/faqTranslation";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * After someone saves an FAQ: write its other language versions (Claude). Body: { id }.
 * Runs as the signed-in user, so it can only write FAQs they may edit. Returns { languages } written.
 */
export async function POST(request: NextRequest) {
  const supabase = await getSupabaseServer();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!claudeConfigured()) return NextResponse.json({ error: "not_configured" }, { status: 503 });
  const { id } = (await request.json().catch(() => ({}))) as { id?: string };
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  try {
    return NextResponse.json({ languages: await translateFaq(supabase, id) });
  } catch (e) {
    console.error("[faqs/translate]", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Translation failed" }, { status: 502 });
  }
}
