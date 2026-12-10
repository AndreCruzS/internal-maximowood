import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseServer } from "@/lib/supabase/server";
import { getLocale } from "@/lib/i18n/server";
import {
  ASK_MAIA_DAILY_LIMIT_DEFAULT, ASK_MAIA_MAX_QUESTION, askMaiaEnabled, cleanHistory, findSensitive, hrTeamFor,
} from "@/lib/askMaia";
import { askMaia } from "@/server/askMaia";
import { claude, claudeConfigured } from "@/server/claude";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * POST { question, history? } → NDJSON stream of AskMaiaEvent (searching…, then the answer).
 * Runs as the signed-in person (their Supabase session), so Maia only sees what they may read.
 * Nothing about the conversation is stored; unanswered questions are logged without a user id.
 */
export async function POST(request: NextRequest) {
  if (!askMaiaEnabled()) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const supabase = await getSupabaseServer();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  // Refuse requests started by another site, even with a valid session cookie.
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (request.headers.get("sec-fetch-site") === "cross-site" || (origin && (() => {
    try { return new URL(origin).host !== host; } catch { return true; }
  })())) {
    return NextResponse.json({ error: "cross_site" }, { status: 403 });
  }

  if (!claudeConfigured()) return NextResponse.json({ error: "not_configured" }, { status: 503 });

  const body = (await request.json().catch(() => null)) as { question?: unknown; history?: unknown } | null;
  const question = typeof body?.question === "string" ? body.question.trim() : "";
  if (!question || question.length > ASK_MAIA_MAX_QUESTION) return NextResponse.json({ error: "bad_question" }, { status: 400 });
  const sensitive = findSensitive(question);
  if (sensitive) return NextResponse.json({ error: "sensitive", kind: sensitive }, { status: 400 });
  const history = cleanHistory(body?.history);

  const dailyLimit = Number(process.env.ASK_MAIA_DAILY_LIMIT) || ASK_MAIA_DAILY_LIMIT_DEFAULT;
  const { data: allowed, error: limitError } = await supabase.rpc("ask_maia_take_question", { daily_limit: dailyLimit });
  if (limitError) {
    console.error("[ask-maia] limit check failed (is migration 0057 applied?)", limitError.message);
    return NextResponse.json({ error: "not_configured" }, { status: 503 });
  }
  if (!allowed) return NextResponse.json({ error: "daily_limit" }, { status: 429 });

  const [locale, { data: person }, boss] = await Promise.all([
    getLocale(),
    supabase.from("people").select("live_country, office").eq("user_id", user.id).maybeSingle(),
    supabase.rpc("ask_maia_my_manager"), // 0059; missing → no name
  ]);
  const manager = (!boss.error && Array.isArray(boss.data) && boss.data[0]) || null;
  console.log(`[ask-maia] question (${question.length} chars)`); // never log the text

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: unknown) => controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      try {
        for await (const event of askMaia({ supabase, claude, question, history, locale, hrTeam: hrTeamFor(person), manager })) {
          send(event);
          if (event.type === "answer" && !event.answered) {
            const { error } = await supabase.from("assistant_unanswered").insert({ question, language: locale });
            if (error) console.error("[ask-maia] unanswered log failed", error.message);
          }
        }
      } catch (e) {
        console.error("[ask-maia] failed", e instanceof Error ? e.message : e);
        send({ type: "error", code: "failed" });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" },
  });
}
