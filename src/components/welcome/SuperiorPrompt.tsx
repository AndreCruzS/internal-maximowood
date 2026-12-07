"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { getSupabase } from "@/lib/supabase/client";
import { useI18n } from "@/components/I18nProvider";

type Choice = { id: string; name: string; title: string; sameDepartment: boolean };

/** "C-level / partners, together" (migration 0050). */
const CLEVEL = "__clevel__";

/** One required question before the portal: who is your DIRECT superior. */
export default function SuperiorPrompt({ choices }: { choices: Choice[] }) {
  const { t } = useI18n();
  const w = t.welcome;
  const router = useRouter();
  const [superior, setSuperior] = useState("");
  const [busy, setBusy] = useState(false);
  const option = (c: Choice) => <option key={c.id} value={c.id}>{c.name}{c.title ? ` — ${c.title}` : ""}</option>;
  const mine = choices.filter(c => c.sameDepartment);
  const others = choices.filter(c => !c.sameDepartment);

  const save = async () => {
    const supabase = getSupabase();
    if (!supabase) return;
    if (!superior) return toast.error(w.chooseSuperior);
    setBusy(true);
    const { error } = superior === CLEVEL ? await supabase.rpc("set_my_superior_leadership") : await supabase.rpc("set_my_superior", { superior });
    setBusy(false);
    if (error) return toast.error(error.message);
    router.push("/");
    router.refresh();
  };

  return (
    <div className="min-h-screen bg-[#F7F8F7] px-4 py-8 sm:py-14">
      <div className="mx-auto max-w-xl">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/gmx-logo-color.png" alt="GMX Group" className="mb-8 h-9 w-auto" />
        <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm sm:p-8">
          <h1 className="text-2xl font-black text-gray-900">{w.superiorTitle}</h1>
          <p className="mt-2 text-gray-600">{w.superiorIntro}</p>
          <div className="mt-6 rounded-xl border-2 border-[#009f67] bg-[#f2fbf7] p-4">
            <label htmlFor="direct-superior" className="block text-base font-black text-gray-900">
              {w.directSuperior} <span className="text-red-600">*</span>
            </label>
            <p className="mb-3 mt-1 text-sm text-gray-700">{w.directSuperiorHint}</p>
            <select
              id="direct-superior"
              required
              value={superior}
              onChange={e => setSuperior(e.target.value)}
              className="h-11 w-full rounded-lg border border-gray-300 bg-white px-3 text-[15px] outline-none focus:border-[#009f67]"
            >
              <option value="">{w.chooseSuperior}</option>
              <option value={CLEVEL}>{w.cLevel}</option>
              {mine.length > 0 && <optgroup label={w.yourDepartment}>{mine.map(option)}</optgroup>}
              <optgroup label={w.everyoneElse}>{others.map(option)}</optgroup>
            </select>
          </div>
          <div className="mt-6 flex justify-end">
            <button type="button" onClick={save} disabled={busy || !superior} className="flex h-11 items-center gap-2 rounded-lg bg-[#009f67] px-6 font-bold text-white disabled:opacity-50">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <>{w.saveContinue} <ArrowRight className="h-4 w-4" /></>}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
