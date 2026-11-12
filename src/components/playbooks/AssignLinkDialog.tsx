"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { getSupabase } from "@/lib/supabase/client";
import { useMe } from "@/components/MeProvider";
import AssignDialog from "@/components/playbooks/AssignDialog";

/** "Assign" for a document in the Documents list: loads the people directory, then opens the usual assign dialog. */
export default function AssignLinkDialog({ link, onClose }: { link: { id: string; title: string }; onClose: () => void }) {
  const me = useMe();
  const [data, setData] = useState<{ people: { id: string; full_name: string }[]; departments: Record<string, string[]>; open: string[] } | null>(null);

  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase) return;
    void Promise.all([
      supabase.from("people").select("id, full_name").eq("active", true).order("full_name"),
      supabase.from("positions").select("person_id, department_id"),
      supabase.from("playbook_assignments").select("person_id").eq("link_id", link.id).is("completed_at", null),
    ]).then(([people, positions, open]) => {
      const departments: Record<string, string[]> = {};
      for (const p of (positions.data as { person_id: string; department_id: string | null }[] | null) ?? []) {
        if (!p.department_id) continue;
        const list = (departments[p.department_id] ??= []);
        if (!list.includes(p.person_id)) list.push(p.person_id);
      }
      setData({
        people: (people.data as { id: string; full_name: string }[] | null) ?? [],
        departments,
        open: ((open.data as { person_id: string }[] | null) ?? []).map(r => r.person_id),
      });
    });
  }, [link.id]);

  if (!data) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={onClose}>
        <Loader2 className="h-8 w-8 animate-spin text-white" />
      </div>
    );
  }
  return (
    <AssignDialog
      item={{ kind: "link", id: link.id, title: link.title }}
      people={data.people}
      departments={data.departments}
      alreadyOpen={data.open}
      myPersonId={me.personId}
      onClose={onClose}
    />
  );
}
