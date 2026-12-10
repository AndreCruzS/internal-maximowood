"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Maximize2, Sparkles, X } from "lucide-react";
import { useI18n } from "@/components/I18nProvider";
import AskMaia from "@/components/askMaia/AskMaia";

/**
 * Ask Maia from any page: a button in the bottom-right corner opens a chat panel.
 * It stays mounted while hidden, so the conversation survives closing the panel and moving between pages
 * (still only in this tab: nothing is saved). Not shown on /ask-maia, which is the full-page version.
 */
export default function AskMaiaWidget() {
  const { t } = useI18n();
  const a = t.askMaia;
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [started, setStarted] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (pathname?.startsWith("/ask-maia")) return null;

  const iconButton = "rounded-md p-1.5 text-white/90 hover:bg-white/15";
  return (
    <div className="print:hidden">
      {started && (
        <div
          role="dialog"
          aria-label={a.title}
          className={`${open ? "" : "hidden "}fixed inset-x-2 bottom-20 top-16 z-50 overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-2xl sm:inset-x-auto sm:right-5 sm:top-auto sm:h-[min(600px,calc(100vh-7rem))] sm:w-[400px]`}
        >
          <AskMaia
            compact
            headerActions={
              <>
                <Link href="/ask-maia" onClick={() => setOpen(false)} aria-label={a.openFull} title={a.openFull} className={iconButton}>
                  <Maximize2 className="h-4 w-4" />
                </Link>
                <button type="button" onClick={() => setOpen(false)} aria-label={a.close} title={a.close} className={iconButton}>
                  <X className="h-4 w-4" />
                </button>
              </>
            }
          />
        </div>
      )}
      <button
        type="button"
        onClick={() => { setStarted(true); setOpen(o => !o); }}
        aria-label={open ? a.close : a.title}
        aria-expanded={open}
        title={open ? a.close : a.title}
        className="fixed bottom-5 right-5 z-50 flex h-14 w-14 items-center justify-center rounded-full bg-[#009f67] text-white shadow-lg transition-transform hover:scale-105 hover:bg-[#00704a]"
      >
        {open ? <X className="h-6 w-6" /> : <Sparkles className="h-6 w-6" />}
      </button>
    </div>
  );
}
