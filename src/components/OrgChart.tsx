"use client";

import { type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Building2, ChevronDown, ChevronUp, Maximize2, Minus, Plus } from "lucide-react";
import { useI18n } from "@/components/I18nProvider";
import { fmt } from "@/lib/i18n/locale";
import { deptName } from "@/lib/i18n/text";
import type { Person, Position } from "@/components/PeopleView";
import PersonPanel from "@/components/people/PersonPanel";
import { Photo, colorOf } from "@/components/people/shared";
import { levelOf } from "@/lib/orgLevels";

const ROOT = "__gmx__";
const DEFAULT_DEPTH = 2; // levels expanded below the GMX root on first load
/** Height of one row of the chart (card + connectors), so each seniority level gets its own row. */
const ROW = 244; // li padding 28 + ul padding 28 + photo overhang 32 + card 156

/** People not placed yet (W2 roster, migration 0048), one collapsible card per company. */
type Group = { key: string; label: string; members: Position[]; level: number };
/**
 * `band`: the partners people report to together (leadership_group), drawn in one band; `shared`: the
 * positions that report to them together, hung under the band (migration 0051).
 */
type Tree = { children: Map<string, Position[]>; roots: Position[]; groups: Group[]; band: Position[]; shared: Position[]; base: number };

/** Whale-style org chart: top-down cards, collapsible branches, zoom/pan canvas, detail panel. */
export default function OrgChart({ people, positions, dept, isAdmin = false }: { people: Person[]; positions: Position[]; dept: string; isAdmin?: boolean }) {
  const { t } = useI18n();
  const deptLabel = (d: string | null) => deptName(t, d);
  /** "Department · Team", without repeating a team named like its department. */
  const deptTeam = (d: string | null, team: string | null) => {
    const label = deptLabel(d);
    return team && d && !label.toLowerCase().includes(team.toLowerCase()) ? `${label} · ${team}` : label;
  };
  const peopleById = useMemo(() => new Map(people.map(p => [p.id, p])), [people]);

  // Positions in scope; a position whose manager is out of scope hangs off the GMX root.
  const tree: Tree = useMemo(() => {
    const scope = positions.filter(p => dept === "all" || p.department_id === dept);
    const ids = new Set(scope.map(p => p.id));
    const children = new Map<string, Position[]>();
    let roots: Position[] = [];
    const byGroup = new Map<string, Position[]>();
    const managers = new Set(scope.map(p => p.reports_to));
    for (const p of scope) {
      if (p.reports_to && ids.has(p.reports_to)) children.set(p.reports_to, [...(children.get(p.reports_to) ?? []), p]);
      else if (p.placeholder && !managers.has(p.id)) byGroup.set(p.team || "—", [...(byGroup.get(p.team || "—") ?? []), p]);
      else roots.push(p);
    }
    const groups: Group[] = [...byGroup].map(([label, members]) => ({
      key: `group:${label}`,
      label,
      members: members.sort((a, b) => a.sort - b.sort),
      level: Math.max(1, Math.min(...members.map(levelOf)) - 1),
    }));
    // Every top-level person hangs off the GMX box on the row of their level: partners on top,
    // then every C-level on one row, every director on the next, and so on.
    roots.sort((a, b) => levelOf(a) - levelOf(b) || Number(!!a.department_id) - Number(!!b.department_id) || a.sort - b.sort);
    for (const list of children.values()) list.sort((a, b) => a.sort - b.sort);
    const band = roots.filter(p => p.leadership_group);
    const shared = band.length ? roots.filter(p => p.reports_to_leadership && !p.leadership_group) : [];
    if (shared.length) roots = roots.filter(p => !shared.includes(p));
    return { children, roots, groups, band: shared.length ? band : [], shared, base: Math.min(...roots.map(levelOf), ...groups.map(g => g.level)) };
  }, [positions, dept]);

  // Collapsed branches: everything deeper than DEFAULT_DEPTH starts collapsed.
  const defaultCollapsed = useMemo(() => {
    const out = new Set<string>();
    const walk = (p: Position, depth: number) => {
      const kids = tree.children.get(p.id) ?? [];
      if (kids.length && depth >= DEFAULT_DEPTH) out.add(p.id);
      kids.forEach(k => walk(k, depth + 1));
    };
    tree.roots.forEach(r => walk(r, 1));
    tree.shared.forEach(r => walk(r, 2));
    tree.groups.forEach(g => out.add(g.key));
    return out;
  }, [tree]);
  const [collapsedState, setCollapsed] = useState<{ key: Tree; set: Set<string> } | null>(null);
  const collapsed = collapsedState?.key === tree ? collapsedState.set : defaultCollapsed;
  const toggle = (id: string) => {
    const next = new Set(collapsed);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setCollapsed({ key: tree, set: next });
  };
  const expandAll = () => setCollapsed({ key: tree, set: new Set() });
  const collapseAll = () => setCollapsed({ key: tree, set: new Set([...positions.map(p => p.id), ...tree.groups.map(g => g.key)]) });

  // ── Zoom / pan ────────────────────────────────────────────────────────────
  const viewport = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ x: 0, y: 0, scale: 1 });
  const drag = useRef<{ x: number; y: number; vx: number; vy: number; moved: boolean } | null>(null);

  const fit = useCallback((minScale = 0) => {
    const vp = viewport.current;
    const cv = canvas.current;
    if (!vp || !cv) return;
    const w = cv.scrollWidth;
    const h = cv.scrollHeight;
    const scale = Math.max(minScale, Math.min(1, (vp.clientWidth - 48) / w, (vp.clientHeight - 48) / h));
    // Centered on the top of the chart (the GMX box) when it doesn't all fit.
    setView({ scale, x: (vp.clientWidth - w * scale) / 2, y: 72 });
  }, []);

  // Re-fit whenever the visible tree changes shape.
  useEffect(() => {
    const id = requestAnimationFrame(() => fit(0.6));
    return () => cancelAnimationFrame(id);
  }, [fit, tree, collapsed]);

  const zoomBy = (factor: number, cx?: number, cy?: number) =>
    setView(v => {
      const vp = viewport.current;
      const px = cx ?? (vp ? vp.clientWidth / 2 : 0);
      const py = cy ?? (vp ? vp.clientHeight / 2 : 0);
      const scale = Math.min(2, Math.max(0.2, v.scale * factor));
      const k = scale / v.scale;
      return { scale, x: px - (px - v.x) * k, y: py - (py - v.y) * k };
    });

  useEffect(() => {
    const vp = viewport.current;
    if (!vp) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        const r = vp.getBoundingClientRect();
        zoomBy(Math.exp(-e.deltaY * 0.0025), e.clientX - r.left, e.clientY - r.top);
      } else setView(v => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }));
    };
    vp.addEventListener("wheel", onWheel, { passive: false });
    return () => vp.removeEventListener("wheel", onWheel);
  }, []);

  // ── Detail panel ──────────────────────────────────────────────────────────
  const [selected, setSelected] = useState<Position | null>(null);

  /** The card itself: photo, name, title, department. */
  const box = (p: Position, person: Person, color: string) => (
    <button
      type="button"
      onClick={() => !drag.current?.moved && setSelected(p)}
      className="relative block h-[156px] w-56 rounded-xl border-2 bg-white px-4 pb-4 pt-10 text-center shadow-sm transition-shadow hover:shadow-md"
      style={{ borderColor: `${color}55` }}
    >
      <span className="absolute -top-8 left-1/2 -translate-x-1/2">
        <Photo person={person} size={60} color={color} />
      </span>
      <span className="block truncate font-black text-gray-900">{person.full_name}</span>
      <span className="mt-0.5 line-clamp-2 block min-h-8 text-xs leading-4 text-gray-500" title={p.title}>{p.title}</span>
      <span className="mt-2 block truncate text-xs font-bold" style={{ color }}>
        {deptTeam(p.department_id, p.team)}
      </span>
      {!person.user_id && <span className="mt-1 block text-[10px] text-gray-400">{t.people.notSignedIn}</span>}
      {p.reports_to_leadership && !p.reports_to && !tree.shared.includes(p) && (
        <span className="absolute right-2 top-2 rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-bold text-gray-500" title={t.people.cLevel}>↑ {t.people.cLevelShort}</span>
      )}
      <span className="absolute inset-x-0 bottom-0 h-1 rounded-b-[10px]" style={{ background: color }} />
    </button>
  );

  /** The ↓/↑ button under a card that has a branch. */
  const toggleButton = (id: string, n: number, name: string, color: string) => {
    const isCollapsed = collapsed.has(id);
    return (
      <button
        type="button"
        onClick={() => toggle(id)}
        className="absolute -bottom-3.5 left-1/2 z-10 flex h-7 -translate-x-1/2 items-center gap-1 rounded-full border-2 bg-white px-2.5 text-xs font-black text-gray-700 hover:bg-gray-50"
        style={{ borderColor: `${color}88` }}
        aria-expanded={!isCollapsed}
        aria-label={fmt(isCollapsed ? t.people.showReports : t.people.hideReports, { n, name })}
      >
        {n}
        {isCollapsed ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
      </button>
    );
  };

  /** Rows that are skipped become a longer connector, so levels line up. */
  const gapLine = (gap: number) =>
    gap > 0 && <span aria-hidden className="block w-0 border-l-[1.5px] border-[#cbd5d1]" style={{ height: gap * ROW }} />;

  /**
   * One card and its branch. `parentLevel` is the manager's level (for the top row, one above the
   * most senior root).
   */
  const card = (p: Position, parentLevel: number) => {
    const person = peopleById.get(p.person_id);
    if (!person) return null;
    const level = levelOf(p);
    const color = colorOf(p.department_id);
    const kids = tree.children.get(p.id) ?? [];
    return (
      <li key={p.id}>
        {gapLine(level - parentLevel - 1)}
        <div className="relative pt-8" data-band={tree.band.includes(p) || undefined}>
          {box(p, person, color)}
          {kids.length > 0 && toggleButton(p.id, kids.length, person.full_name, color)}
        </div>
        {kids.length > 0 && !collapsed.has(p.id) && <ul>{kids.map(k => card(k, level))}</ul>}
      </li>
    );
  };

  /** The level of the band's row, so what hangs under it lines up by level. */
  const bandLevel = tree.band.length ? Math.min(...tree.band.map(levelOf)) : 1;
  const bandNames = tree.band.map(b => (peopleById.get(b.person_id)?.full_name ?? "").split(/\s+/)[0]).join(" · ");

  /** The connector under the band: whoever reports to the partners together. */
  const together = () => (
    <li key="__together__">
      {gapLine(bandLevel - tree.base)}
      <div className="relative pt-8" data-band>
        <div className="flex h-[156px] w-40 items-end justify-center pb-4">
          <span className="rounded-full border-2 border-[#009f67]/50 bg-white px-3 py-1 text-xs font-black text-[#00704a]" title={bandNames}>
            {t.people.together}
          </span>
        </div>
      </div>
      <ul>{tree.shared.map(s => card(s, bandLevel))}</ul>
    </li>
  );

  /** Top row: the band members side by side, with the "together" connector among them. */
  const rootItems = () => {
    const out: ReactNode[] = [];
    let placed = false;
    for (const r of tree.roots) {
      if (!tree.band.includes(r)) out.push(card(r, tree.base - 1));
      else if (!placed) {
        placed = true;
        tree.band.forEach((b, i) => {
          out.push(card(b, tree.base - 1));
          if (i === Math.floor((tree.band.length - 1) / 2)) out.push(together());
        });
      }
    }
    return out;
  };

  // The band: one shaded box around the partners and the connector, measured after layout.
  const bandBox = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = bandBox.current;
    const cv = canvas.current;
    if (!box || !cv) return;
    const els = [...cv.querySelectorAll<HTMLElement>("[data-band]")];
    if (!els.length) {
      box.style.display = "none";
      return;
    }
    const c = cv.getBoundingClientRect();
    const rects = els.map(e => e.getBoundingClientRect());
    const s = view.scale;
    const left = Math.min(...rects.map(r => r.left));
    const top = Math.min(...rects.map(r => r.top));
    const right = Math.max(...rects.map(r => r.right));
    const bottom = Math.max(...rects.map(r => r.bottom));
    Object.assign(box.style, {
      display: "block",
      left: `${(left - c.left) / s - 20}px`,
      top: `${(top - c.top) / s - 26}px`,
      width: `${(right - left) / s + 40}px`,
      height: `${(bottom - top) / s + 40}px`,
    });
  });

  /** A company's people who aren't placed yet: one card that opens to a grid of them. */
  const groupCard = (g: Group, parentLevel: number) => {
    const color = "#64748b";
    return (
      <li key={g.key}>
        {gapLine(g.level - parentLevel - 1)}
        <div className="relative pt-8">
          <button
            type="button"
            onClick={() => !drag.current?.moved && toggle(g.key)}
            className="relative flex h-[156px] w-56 flex-col items-center justify-center rounded-xl border-2 border-dashed bg-white px-4 text-center shadow-sm transition-shadow hover:shadow-md"
            style={{ borderColor: `${color}66` }}
          >
            <Building2 className="h-8 w-8 text-gray-400" />
            <span className="mt-2 block max-w-full truncate font-black text-gray-900">{g.label}</span>
            <span className="mt-0.5 block text-xs text-gray-500">{fmt(t.people.notPlacedYet, { n: g.members.length })}</span>
            <span className="mt-1 block text-[10px] leading-3 text-gray-400">{t.people.placedOnSignIn}</span>
          </button>
          {toggleButton(g.key, g.members.length, g.label, color)}
        </div>
        {!collapsed.has(g.key) && (
          <div className="flex flex-col items-center">
            <span aria-hidden className="block h-7 w-0 border-l-[1.5px] border-[#cbd5d1]" />
            <div className="grid grid-cols-4 gap-x-4 gap-y-2 rounded-2xl border-2 border-dashed border-[#cbd5d1] p-4">
              {g.members.map(p => {
                const person = peopleById.get(p.person_id);
                return person && <div key={p.id} className="relative pt-8">{box(p, person, colorOf(p.department_id))}</div>;
              })}
            </div>
          </div>
        )}
      </li>
    );
  };

  const btn = "flex h-9 w-9 items-center justify-center rounded-lg text-gray-600 hover:bg-gray-100";

  return (
    <div className="relative overflow-hidden rounded-xl border border-gray-200 bg-[#f4f6f5]">
      {/* Toolbar */}
      <div className="absolute left-3 top-3 z-20 flex items-center gap-1 rounded-xl border border-gray-200 bg-white p-1 shadow-sm">
        <button type="button" className={btn} onClick={() => zoomBy(1.2)} aria-label={t.people.zoomIn}><Plus className="h-4 w-4" /></button>
        <button type="button" className={btn} onClick={() => zoomBy(1 / 1.2)} aria-label={t.people.zoomOut}><Minus className="h-4 w-4" /></button>
        <button type="button" className={btn} onClick={() => fit()} aria-label={t.people.fit}><Maximize2 className="h-4 w-4" /></button>
        <button type="button" className="h-9 rounded-lg px-2 text-xs font-bold text-gray-600 hover:bg-gray-100" onClick={() => setView(v => ({ ...v, scale: 1 }))}>
          {Math.round(view.scale * 100)}%
        </button>
        <span className="mx-1 h-5 w-px bg-gray-200" />
        <button type="button" className="h-9 rounded-lg px-2 text-xs font-bold text-gray-600 hover:bg-gray-100" onClick={expandAll}>{t.people.expandAll}</button>
        <button type="button" className="h-9 rounded-lg px-2 text-xs font-bold text-gray-600 hover:bg-gray-100" onClick={collapseAll}>{t.people.collapseAll}</button>
      </div>

      {/* Canvas */}
      <div
        ref={viewport}
        className="h-[72vh] min-h-[480px] cursor-grab touch-none select-none active:cursor-grabbing"
        onPointerDown={e => {
          drag.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false };
        }}
        onPointerMove={e => {
          const d = drag.current;
          if (!d) return;
          const dx = e.clientX - d.x;
          const dy = e.clientY - d.y;
          if (!d.moved && Math.hypot(dx, dy) > 4) {
            d.moved = true;
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          }
          if (d.moved) setView(v => ({ ...v, x: d.vx + dx, y: d.vy + dy }));
        }}
        onPointerUp={() => {
          // Let the click that ends a drag be ignored, then reset.
          setTimeout(() => (drag.current = null), 0);
        }}
      >
        <div ref={canvas} className="orgchart relative inline-block origin-top-left px-6 pb-10" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}>
          <div ref={bandBox} aria-hidden className="pointer-events-none absolute hidden rounded-3xl border-2 border-dashed border-[#009f67]/40 bg-[#009f67]/[0.06]">
            <span className="absolute left-4 top-1.5 text-[11px] font-black uppercase tracking-widest text-[#00704a]/70">{bandNames}</span>
          </div>
          {tree.roots.length + tree.groups.length === 0 ? (
            <p className="p-10 text-sm text-gray-500">{t.people.noOne}</p>
          ) : (
            <ul>
              <li key={ROOT}>
                <div className="rounded-2xl border-2 border-[#009f67]/40 bg-white px-6 pb-5 pt-4 shadow-sm">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/brand/gmx-logo-color.png" alt="GMX Group" className="mx-auto h-8 w-auto" />
                </div>
                <ul>
                  {rootItems()}
                  {tree.groups.map(g => groupCard(g, tree.base - 1))}
                </ul>
              </li>
            </ul>
          )}
        </div>
      </div>

      <p className="pointer-events-none absolute bottom-3 right-4 text-[11px] text-gray-400">{t.people.hint}</p>

      {/* Detail panel */}
      {selected && <PersonPanel position={selected} people={people} positions={positions} isAdmin={isAdmin} onSelect={setSelected} onClose={() => setSelected(null)} />}
    </div>
  );
}
