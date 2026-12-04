"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { getSupabase } from "@/lib/supabase/client";

export type Shortcut = { id: string; title: string; href: string; external: boolean; sort: number };

type Me = {
  loaded: boolean;
  userId: string | null;
  /** The signed-in person's org-chart entry (people.id), once they've claimed it. */
  personId: string | null;
  name: string;
  role: "member" | "leader" | "admin";
  departmentId: string | null;
  isAdmin: boolean;
  /** Full admin over every department's content (false for restricted admins, 0041). */
  contentAdmin: boolean;
  /** The department someone posts into by default: their profile department, else their org-chart one. */
  homeDepartment: string | null;
  /** Full admins manage everything; leaders and restricted admins manage their own department. */
  canManage: (department: string | null | undefined) => boolean;
  /** Department pages this person was chosen to edit (0044). */
  editorOf: string[];
  /** May add tools, documents and FAQs to this department page: canManage, or chosen as one of its editors. */
  canEditContent: (department: string | null | undefined) => boolean;
  shortcuts: Shortcut[];
  isShortcut: (href: string) => boolean;
  toggleShortcut: (s: { title: string; href: string; external?: boolean }) => Promise<void>;
};

const Ctx = createContext<Me | null>(null);

/** Who's signed in (role, department, people entry) and their pinned shortcuts — for the whole intranet. */
export function MeProvider({ isAdmin, children }: { isAdmin: boolean; children: React.ReactNode }) {
  const [state, setState] = useState<{ loaded: boolean; userId: string | null; personId: string | null; name: string; role: Me["role"]; departmentId: string | null; contentScope: "all" | "own" | null; teams: string[]; editorOf: string[] }>({
    loaded: false, userId: null, personId: null, name: "", role: "member", departmentId: null, contentScope: null, teams: [], editorOf: [],
  });
  const [shortcuts, setShortcuts] = useState<Shortcut[]>([]);

  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase) return;
    let active = true;
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user || !active) return;
      // First visit: create the intranet profile for this login (no-op afterwards).
      await supabase.rpc("ensure_my_profile");
      const [profile, person, cuts, content] = await Promise.all([
        supabase.from("profiles").select("role, department_id, full_name").eq("user_id", user.id).maybeSingle(),
        supabase.from("people").select("id, full_name, positions(department_id)").eq("user_id", user.id).maybeSingle(),
        supabase.from("shortcuts").select("id, title, href, external, sort").order("sort").order("created_at"),
        supabase.rpc("is_content_admin"),
      ]);
      // Department pages they were chosen to edit (before migration 0044 the table doesn't exist: none).
      const editing = person.data?.id
        ? await supabase.from("department_editors").select("department_id").eq("person_id", person.data.id)
        : { data: [] };
      if (!active) return;
      setState({
        loaded: true,
        userId: user.id,
        personId: person.data?.id ?? null,
        name: person.data?.full_name || profile.data?.full_name || (user.user_metadata?.name as string | undefined) || user.email || "",
        role: (profile.data?.role as Me["role"]) ?? "member",
        departmentId: profile.data?.department_id ?? null,
        // Before migration 0041 the function doesn't exist: admins keep full content rights.
        contentScope: content.error ? null : content.data === true ? "all" : "own",
        teams: ((person.data as { positions?: { department_id: string | null }[] } | null)?.positions ?? []).map(x => x.department_id).filter((x): x is string => !!x),
        editorOf: ((editing.data as { department_id: string }[] | null) ?? []).map(x => x.department_id),
      });
      setShortcuts((cuts.data as Shortcut[] | null) ?? []);
    })();
    return () => {
      active = false;
    };
  }, []);

  const admin = isAdmin || state.role === "admin";
  const contentAdmin = admin && state.contentScope !== "own";
  const canManage = useCallback(
    (department: string | null | undefined) =>
      contentAdmin ||
      (!!department && state.role === "leader" && department === state.departmentId) ||
      // Restricted admins (0041/0042): the departments they're on (org chart or profile).
      (!!department && admin && (department === state.departmentId || state.teams.includes(department))),
    [contentAdmin, admin, state.role, state.departmentId, state.teams],
  );
  const canEditContent = useCallback(
    (department: string | null | undefined) => canManage(department) || (!!department && state.editorOf.includes(department)),
    [canManage, state.editorOf],
  );

  const toggleShortcut = useCallback(
    async ({ title, href, external = false }: { title: string; href: string; external?: boolean }) => {
      const supabase = getSupabase();
      if (!supabase) return;
      const existing = shortcuts.find(s => s.href === href);
      if (existing) {
        setShortcuts(list => list.filter(s => s.id !== existing.id));
        const { error } = await supabase.from("shortcuts").delete().eq("id", existing.id);
        if (error) {
          toast.error(error.message);
          setShortcuts(list => [...list, existing]);
        }
      } else {
        const { data, error } = await supabase
          .from("shortcuts")
          .insert({ title, href, external, sort: shortcuts.length })
          .select("id, title, href, external, sort")
          .single();
        if (error) toast.error(error.message);
        else setShortcuts(list => [...list, data as Shortcut]);
      }
    },
    [shortcuts],
  );

  const value = useMemo<Me>(
    () => ({
      ...state,
      isAdmin: admin,
      contentAdmin,
      homeDepartment: state.departmentId ?? state.teams[0] ?? null,
      canManage,
      canEditContent,
      shortcuts,
      isShortcut: (href: string) => shortcuts.some(s => s.href === href),
      toggleShortcut,
    }),
    [state, admin, contentAdmin, canManage, canEditContent, shortcuts, toggleShortcut],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useMe(): Me {
  const v = useContext(Ctx);
  if (!v) throw new Error("useMe outside MeProvider");
  return v;
}
