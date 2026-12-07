"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { getSupabase } from "@/lib/supabase/client";
import { useI18n } from "@/components/I18nProvider";
import { DEPARTMENTS } from "@/lib/intranet";
import { deptName } from "@/lib/i18n/text";
import { fmt } from "@/lib/i18n/locale";
import { descendants, levelOf } from "@/lib/orgLevels";
import type { Person, Position } from "@/components/PeopleView";

/** "C-level / partners, together" (migration 0050). */
const CLEVEL = "__clevel__";
const valueOf = (p: Position) => p.reports_to ?? (p.reports_to_leadership ? CLEVEL : "");

/**
 * Admins: everyone's direct superior in one table, changed in place. Flags people who report to a
 * department head while someone between them exists in the department: often the head was picked
 * instead of the direct lead.
 */
export default function ReportingLines({ people, positions, dept }: { people: Person[]; positions: Position[]; dept: string }) {
  const { t } = useI18n();
  const r = t.reportingLines;
  const router = useRouter();
  const [onlyCheck, setOnlyCheck] = useState(false);
  const [saved, setSaved] = useState<Map<string, string>>(new Map());
  const [busy, setBusy] = useState<string | null>(null);
  const names = useMemo(() => new Map(people.map(p => [p.id, p.full_name])), [people]);
  const byId = useMemo(() => new Map(positions.map(p => [p.id, p])), [positions]);
  const current = (p: Position) => saved.get(p.id) ?? valueOf(p);

  const options = useMemo(
    () =>
      positions
        .filter(p => names.has(p.person_id))
        .sort((a, b) => names.get(a.person_id)!.localeCompare(names.get(b.person_id)!) || a.sort - b.sort),
    [positions, names],
  );

  /** Reports to someone two or more levels up while a person in between exists in the department. */
  const toCheck = (p: Position) => {
    const v = current(p);
    const boss = v === CLEVEL ? null : byId.get(v);
    if (!p.department_id || (!boss && v !== CLEVEL)) return false;
    const bossLevel = boss ? levelOf(boss) : 2;
    const mine = levelOf(p);
    return positions.some(q => q.id !== p.id && q.id !== boss?.id && q.department_id === p.department_id && levelOf(q) > bossLevel && levelOf(q) < mine);
  };

  const order = ["leadership", ...DEPARTMENTS.map(d => d.id)];
  const rows = positions
    .filter(p => names.has(p.person_id) && (dept === "all" || p.department_id === dept))
    .filter(p => !onlyCheck || toCheck(p))
    .sort(
      (a, b) =>
        order.indexOf(a.department_id ?? "leadership") - order.indexOf(b.department_id ?? "leadership") ||
        levelOf(a) - levelOf(b) ||
        names.get(a.person_id)!.localeCompare(names.get(b.person_id)!),
    );

  const save = async (p: Position, value: string) => {
    const supabase = getSupabase();
    if (!supabase) return;
    setBusy(p.id);
    const { error } = await supabase
      .from("positions")
      .update({ reports_to: value && value !== CLEVEL ? value : null, reports_to_leadership: value === CLEVEL })
      .eq("id", p.id);
    setBusy(null);
    if (error) return toast.error(error.message);
    setSaved(m => new Map(m).set(p.id, value));
    toast.success(fmt(r.saved, { name: names.get(p.person_id) ?? "" }));
    router.refresh();
  };

  const field = "h-9 w-full rounded-lg border border-gray-300 bg-white px-2 text-sm outline-none focus:border-[#009f67]";
  return (
    <div className="rounded-xl border border-gray-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 p-4">
        <p className="max-w-2xl text-sm text-gray-600">{r.intro}</p>
        <label className="flex items-center gap-2 text-sm font-bold text-gray-700">
          <input type="checkbox" checked={onlyCheck} onChange={e => setOnlyCheck(e.target.checked)} className="accent-[#009f67]" />
          {r.onlyCheck}
        </label>
      </div>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-[11px] font-black uppercase tracking-widest text-gray-400">
            <th className="px-4 py-2">{r.person}</th>
            <th className="px-4 py-2">{r.position}</th>
            <th className="w-[38%] px-4 py-2">{r.superior}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p, i) => {
            const head = i === 0 || rows[i - 1].department_id !== p.department_id;
            const blocked = descendants(p.id, positions);
            const flag = toCheck(p);
            return [
              head && (
                <tr key={`h-${p.department_id}`} className="bg-gray-50">
                  <td colSpan={3} className="px-4 py-1.5 text-xs font-black text-gray-700">{deptName(t, p.department_id)}</td>
                </tr>
              ),
              <tr key={p.id} className="border-t border-gray-100 align-top">
                <td className="px-4 py-2 font-bold text-gray-900">{names.get(p.person_id)}</td>
                <td className="px-4 py-2 text-gray-600">
                  {p.title}
                  {p.team && <span className="text-gray-400"> · {p.team}</span>}
                </td>
                <td className="px-4 py-2">
                  <div className="flex items-center gap-2">
                    <select value={current(p)} disabled={busy === p.id} onChange={e => save(p, e.target.value)} className={field} aria-label={`${r.superior}: ${names.get(p.person_id)}`}>
                      <option value="">{t.orgAdmin.nobody}</option>
                      <option value={CLEVEL}>{t.orgAdmin.cLevel}</option>
                      {options.filter(o => !blocked.has(o.id)).map(o => (
                        <option key={o.id} value={o.id}>{names.get(o.person_id)} — {o.title}</option>
                      ))}
                    </select>
                    {busy === p.id ? <Loader2 className="h-4 w-4 shrink-0 animate-spin text-gray-400" /> : saved.has(p.id) ? <Check className="h-4 w-4 shrink-0 text-[#009f67]" /> : null}
                  </div>
                  {flag && (
                    <p className="mt-1 flex gap-1 text-[11px] text-amber-800">
                      <AlertTriangle className="mt-px h-3 w-3 shrink-0" /> {r.check}
                    </p>
                  )}
                </td>
              </tr>,
            ];
          })}
        </tbody>
      </table>
      {rows.length === 0 && <p className="p-6 text-sm text-gray-500">{r.none}</p>}
    </div>
  );
}
