import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { claudeConfigured } from "@/server/claude";
import { fillMissingTranslations } from "@/server/faqTranslation";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Nightly: any FAQ still missing a language (a translation that failed on save, or a question added by SQL)
// gets it from the version a person wrote. Guarded by CRON_SECRET.
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET is not configured" }, { status: 500 });
  if (request.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: "SUPABASE_SERVICE_ROLE_KEY is not configured" }, { status: 500 });
  if (!claudeConfigured()) return NextResponse.json({ error: "Claude isn't configured (AI Gateway or ANTHROPIC_API_KEY)" }, { status: 500 });
  try {
    return NextResponse.json({ ok: true, ...(await fillMissingTranslations(admin)) });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
