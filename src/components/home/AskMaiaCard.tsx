"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowUp, Sparkles } from "lucide-react";
import { useI18n } from "@/components/I18nProvider";
import { ASK_MAIA_MAX_QUESTION } from "@/lib/askMaia";

/** Home shortcut to Ask Maia: type a question here and it opens the Ask Maia page already answering it. */
export default function AskMaiaCard({ className = "" }: { className?: string }) {
  const { t } = useI18n();
  const a = t.askMaia;
  const router = useRouter();
  const [q, setQ] = useState("");
  const go = (text: string) => {
    const question = text.trim();
    router.push(question ? `/ask-maia?q=${encodeURIComponent(question)}` : "/ask-maia");
  };

  return (
    <section className={`rounded-xl border border-[#b8e6d3] bg-[#f2fbf7] px-4 py-3 ${className}`}>
      <form onSubmit={e => { e.preventDefault(); go(q); }} className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex min-w-0 items-center gap-2.5 sm:w-56">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#009f67]">
            <Sparkles className="h-4 w-4 text-white" />
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-black text-gray-900">{a.title}</span>
            <span className="block text-xs leading-snug text-gray-600">{a.homeHint}</span>
          </span>
        </div>
        <div className="flex min-w-[14rem] flex-1 items-center gap-2 rounded-lg border border-gray-300 bg-white py-1 pl-3 pr-1 focus-within:border-[#009f67]">
          <input
            value={q}
            onChange={e => setQ(e.target.value.slice(0, ASK_MAIA_MAX_QUESTION))}
            placeholder={a.example1}
            aria-label={a.placeholder}
            className="min-w-0 flex-1 bg-transparent py-1 text-sm outline-none placeholder:text-gray-400"
          />
          <button type="submit" aria-label={a.ask} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#009f67] text-white hover:bg-[#00704a]">
            <ArrowUp className="h-4 w-4" />
          </button>
        </div>
      </form>
    </section>
  );
}
