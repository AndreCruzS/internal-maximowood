"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUp, ExternalLink, Loader2, RotateCcw, ShieldAlert, Sparkles } from "lucide-react";
import { useI18n } from "@/components/I18nProvider";
import { fmt } from "@/lib/i18n/locale";
import { ASK_MAIA_MAX_QUESTION, answerAsText, findSensitive, splitAnswer, type AskMaiaEvent, type Source } from "@/lib/askMaia";

type Entry = { role: "user" | "assistant"; text: string; sources?: Source[]; answered?: boolean };

/**
 * The conversation lives only in this component: nothing is saved, on the server or in the browser.
 * `initialQuestion` (the home page's box, /ask-maia?q=…) is asked once on arrival, then dropped from the URL
 * so a reload doesn't ask it again.
 */
export default function AskMaia({ initialQuestion = "", compact = false, headerActions }: {
  initialQuestion?: string;
  /** The corner chat panel (AskMaiaWidget): header bar, scrolling messages, box at the bottom. */
  compact?: boolean;
  /** Extra buttons in the compact header (open full page, close). */
  headerActions?: React.ReactNode;
}) {
  const { t } = useI18n();
  const a = t.askMaia;
  const [entries, setEntries] = useState<Entry[]>([]);
  const [question, setQuestion] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = status !== null;
  const bottom = useRef<HTMLDivElement>(null);
  const askedInitial = useRef(false);

  const errorText = (code: string) => ({
    sensitive: a.errSensitive, daily_limit: a.errDailyLimit, not_configured: a.errNotConfigured,
    refusal: a.errRefusal, too_long: a.errTooLong, Unauthorized: a.errSignIn,
  } as Record<string, string>)[code] ?? a.errFailed;

  async function ask(text: string) {
    const q = text.trim();
    if (!q || busy) return;
    if (findSensitive(q)) { setError(a.errSensitive); return; }
    setError(null);
    const history = entries.map(({ role, text: tx, sources }) => ({ role, text: role === "assistant" ? answerAsText(tx, sources ?? []) : tx }));
    setEntries(e => [...e, { role: "user", text: q }]);
    setQuestion("");
    setStatus(a.thinking);
    try {
      const res = await fetch("/api/ask-maia", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question: q, history }),
      });
      if (!res.ok || !res.body) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? "failed");
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let gotAnswer = false;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          const ev = JSON.parse(line) as AskMaiaEvent;
          if (ev.type === "searching") setStatus(fmt(a.searching, { q: ev.query }));
          if (ev.type === "answer") {
            gotAnswer = true;
            setEntries(e => [...e, { role: "assistant", text: ev.text, sources: ev.sources, answered: ev.answered }]);
          }
          if (ev.type === "error") throw new Error(ev.code);
        }
      }
      if (!gotAnswer) throw new Error("failed");
    } catch (e) {
      // the question stays out of the history if it got no answer
      setEntries(es => (es.at(-1)?.role === "user" ? es.slice(0, -1) : es));
      setQuestion(q);
      setError(errorText(e instanceof Error ? e.message : "failed"));
    } finally {
      setStatus(null);
      requestAnimationFrame(() => bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" }));
    }
  }


  useEffect(() => {
    if (askedInitial.current || !initialQuestion.trim()) return;
    askedInitial.current = true;
    window.history.replaceState(null, "", "/ask-maia");
    void ask(initialQuestion);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, [initialQuestion]);


  const reset = () => { setEntries([]); setError(null); };

  const examples = entries.length === 0 && (
    <div className="space-y-2">
      <p className="text-sm font-semibold text-gray-700">{a.tryAsking}</p>
      <div className="flex flex-wrap gap-2">
        {[a.example1, a.example2, a.example3].map(ex => (
          <button key={ex} type="button" onClick={() => ask(ex)} disabled={busy}
            className={`rounded-full border border-gray-300 bg-white text-gray-700 hover:border-[#009f67] hover:text-[#009f67] ${compact ? "px-2.5 py-1 text-xs" : "px-3 py-1.5 text-sm"}`}>
            {ex}
          </button>
        ))}
      </div>
    </div>
  );

  const privacy = (
    <div className={`flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900 ${compact ? "text-xs" : "text-sm"}`}>
      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
      <span>{a.privacy}</span>
    </div>
  );

  const messages = (
    <div className="space-y-4">
      {entries.map((e, i) => e.role === "user" ? (
        <div key={i} className={`ml-auto max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-[#009f67] px-4 py-2.5 text-white ${compact ? "text-sm" : ""}`}>
          {e.text}
        </div>
      ) : (
        <div key={i} className={`space-y-3 rounded-2xl rounded-bl-sm border border-gray-200 bg-white px-4 py-3 ${compact ? "max-w-[95%] text-sm" : "max-w-[90%]"}`}>
          {/* plain text; the only links are [[S1]] refs, resolved to sources the server built */}
          <p className="whitespace-pre-wrap text-gray-900">
            {splitAnswer(e.text, e.sources ?? []).map((part, j) => typeof part === "string" ? part : <SourceLink key={j} source={part} inline />)}
          </p>
          {e.sources && e.sources.length > 0 && (
            <div className="border-t border-gray-100 pt-2">
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">{a.sources}</p>
              <ul className="space-y-1">
                {e.sources.map(s => (
                  <li key={s.ref} className="text-sm"><SourceLink source={s} /></li>
                ))}
              </ul>
            </div>
          )}
          {e.answered === false && (
            <Link href="/departments/hr" className="inline-block text-sm font-semibold text-[#009f67] hover:underline">{a.openHr}</Link>
          )}
        </div>
      ))}
      {status && (
        <div className="flex items-center gap-2 text-sm text-gray-500">
          <Loader2 className="h-4 w-4 animate-spin" /> {status}
        </div>
      )}
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <div ref={bottom} />
    </div>
  );

  const form = (
    <form onSubmit={e => { e.preventDefault(); ask(question); }} className="relative">
      <textarea
        value={question}
        onChange={e => setQuestion(e.target.value.slice(0, ASK_MAIA_MAX_QUESTION))}
        onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); ask(question); } }}
        placeholder={a.placeholder}
        rows={compact ? 2 : 3}
        disabled={busy}
        aria-label={a.placeholder}
        className="w-full resize-none rounded-xl border border-gray-300 bg-white px-3 py-2.5 pr-12 text-sm outline-none focus:border-[#009f67] disabled:bg-gray-50"
      />
      <button type="submit" disabled={busy || !question.trim()} aria-label={a.ask}
        className="absolute bottom-3 right-3 rounded-full bg-[#009f67] p-1.5 text-white disabled:opacity-40">
        <ArrowUp className="h-4 w-4" />
      </button>
    </form>
  );

  const newChat = entries.length > 0 && (
    <button type="button" onClick={reset} disabled={busy}
      className={compact
        ? "flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-white/90 hover:bg-white/15 disabled:opacity-50"
        : "flex shrink-0 items-center gap-1.5 rounded-lg border border-gray-300 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50"}>
      <RotateCcw className={compact ? "h-3.5 w-3.5" : "h-4 w-4"} /> {a.newChat}
    </button>
  );

  if (compact) {
    return (
      <div className="flex h-full flex-col">
        <div className="flex items-center gap-2 bg-[#00704a] px-4 py-3 text-white">
          <Sparkles className="h-5 w-5 shrink-0" />
          <p className="flex-1 font-black">{a.title}</p>
          {newChat}
          {headerActions}
        </div>
        <div className="flex-1 space-y-4 overflow-y-auto bg-gray-50 p-4">
          {privacy}
          {examples}
          {messages}
        </div>
        <div className="space-y-1.5 border-t border-gray-200 bg-white p-3">
          {form}
          <p className="text-[11px] text-gray-400">{a.disclaimer}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-black text-gray-900">
            <Sparkles className="h-6 w-6 text-[#009f67]" /> {a.title}
          </h1>
          <p className="text-gray-500">{a.subtitle}</p>
        </div>
        {newChat}
      </div>
      {privacy}
      {examples}
      {messages}
      {form}
      <p className="text-xs text-gray-400">{a.disclaimer}</p>
    </div>
  );
}

function SourceLink({ source, inline = false }: { source: Source; inline?: boolean }) {
  const cls = `text-[#009f67] hover:underline ${inline ? "font-semibold" : ""}`;
  return source.href.startsWith("/") ? (
    <Link href={source.href} className={cls}>{source.title}</Link>
  ) : (
    <a href={source.href} target="_blank" rel="noopener noreferrer" className={`inline-flex items-center gap-0.5 ${cls}`}>
      {source.title}<ExternalLink className="h-3 w-3" />
    </a>
  );
}
