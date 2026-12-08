"use client";

import { useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertCircle, AlertTriangle, ChevronDown, Container, FileSpreadsheet, MapPin, RefreshCw, Search, Ship, Upload,
} from "lucide-react";
import { useArrivals } from "@/lib/api";
import { matchesSearch, weekStart, type ArrivalLoad, type ArrivalRow, type ArrivalsPreview } from "@/lib/arrivals";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const GREEN = "#009f67";
const INK = "#00704a";

export const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** "Dec 12" (with the year when it isn't this year). */
export function fmtDate(iso: string | null, opts: { month?: boolean } = {}): string {
  if (!iso) return "—";
  const d = new Date(`${iso}T00:00:00Z`);
  const thisYear = d.getUTCFullYear() === new Date().getFullYear();
  return d.toLocaleDateString("en-US", {
    timeZone: "UTC", month: opts.month ? "long" : "short", ...(opts.month ? {} : { day: "numeric" }),
    ...(thisYear ? {} : { year: "numeric" }),
  });
}

/** "~Dec 12" / "January (TBC)" for a load's ETA. */
export const etaLabel = (l: Pick<ArrivalLoad, "eta" | "etaText" | "etaApprox">) =>
  l.etaApprox ? `${fmtDate(l.eta, { month: true })} (TBC)` : l.eta ? fmtDate(l.eta) : l.etaText || "TBC";

const fmtNum = (n: number, digits = 0) => n.toLocaleString("en-US", { maximumFractionDigits: digits });
const fmtContainers = (n: number | null) => (n == null ? "" : n >= 0.95 ? `${fmtNum(n, 1)} × 40'` : `part of a 40' (${Math.round(n * 100)}%)`);

const STATUS: Record<ArrivalLoad["statusKey"], { bg: string; fg: string }> = {
  on_the_way: { bg: "#e0ecff", fg: "#1f5fd0" },
  released: { bg: "#e0f5ee", fg: INK },
  awaiting_booking: { bg: "#f1f1f1", fg: "#555" },
  on_hold: { bg: "#fde8e8", fg: "#b42318" },
  other: { bg: "#f1f1f1", fg: "#555" },
};

type Show = "stock" | "sold" | "all";

type Group = { key: string; label: string; hint?: string; tone?: "warn"; loads: ArrivalRow[] };

function groupLoads(loads: ArrivalRow[], today: string): Group[] {
  const thisWeek = weekStart(today);
  const groups = new Map<string, Group>();
  const add = (key: string, label: string, l: ArrivalRow, extra: Partial<Group> = {}) => {
    if (!groups.has(key)) groups.set(key, { key, label, loads: [], ...extra });
    groups.get(key)!.loads.push(l);
  };
  for (const l of loads) {
    if (!l.eta) add("~tbc", "Date to be confirmed", l);
    else if (l.etaApprox) add(`m${l.eta}`, `${fmtDate(l.eta, { month: true })} · date to be confirmed`, l);
    else if (l.eta < today) add("!late", "ETA passed, not on the sheet as arrived", l, { tone: "warn", hint: "Check with logistics before promising these." });
    else {
      const w = weekStart(l.eta);
      const label = w === thisWeek ? "This week" : w === weekStart(addDays(today, 7)) ? "Next week" : `Week of ${fmtDate(w)}`;
      add(`w${w}`, label, l);
    }
  }
  const order = (k: string) => (k === "!late" ? "0" : k === "~tbc" ? "9" : k.startsWith("m") ? `2${k.slice(1)}~` : `1${k.slice(1)}`);
  return [...groups.values()]
    .sort((a, b) => (order(a.key) < order(b.key) ? -1 : 1))
    .map(g => ({ ...g, loads: g.loads.sort((a, b) => (a.eta ?? "").localeCompare(b.eta ?? "") || a.specie.localeCompare(b.specie)) }));
}

const addDays = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

export default function Arrivals({ initialSearch = "" }: { initialSearch?: string }) {
  const { data, isLoading, error, refetch, isFetching } = useArrivals();
  const [search, setSearch] = useState(initialSearch);
  const [specie, setSpecie] = useState("all");
  const [destination, setDestination] = useState("all");
  const [show, setShow] = useState<Show>("stock");
  const [showGone, setShowGone] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const today = todayIso();

  const loads = useMemo(() => data?.loads ?? [], [data]);
  const species = useMemo(() => [...new Set(loads.map(l => l.specie))].sort(), [loads]);
  const destinations = useMemo(() => [...new Set(loads.map(l => l.destination).filter(Boolean))].sort(), [loads]);

  const filtered = useMemo(() => {
    return loads.filter(l =>
      (show === "all" || (show === "stock") === l.forStock) &&
      (specie === "all" || l.specie === specie) &&
      (destination === "all" || l.destination === destination) &&
      matchesSearch(l, search),
    );
  }, [loads, search, specie, destination, show]);

  const groups = useMemo(() => groupLoads(filtered, today), [filtered, today]);
  const containers = filtered.reduce((s, l) => s + (l.containers ?? 0), 0);
  const lf = filtered.reduce((s, l) => s + (l.estLf ?? 0), 0);
  const next = filtered.filter(l => l.eta && !l.etaApprox && l.eta >= today).sort((a, b) => a.eta!.localeCompare(b.eta!))[0];
  const ageDays = data?.upload
    ? Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${data.upload.createdAt.slice(0, 10)}T00:00:00Z`)) / 86400000)
    : 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-black uppercase tracking-wide text-[#1A1A1A]">Arrivals</h2>
          <p className="mt-0.5 flex items-center gap-1 text-xs text-[#888]">
            <FileSpreadsheet className="h-3 w-3" style={{ color: GREEN }} />
            {data?.upload
              ? <>Positions{data.upload.week ? ` week ${data.upload.week}` : ""} · uploaded {new Date(data.upload.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}{data.upload.uploadedByName ? ` by ${data.upload.uploadedByName}` : ""}{data.upload.source === "email" ? " (from email)" : ""}</>
              : "Loads we bought that are on their way, from logistics' weekly positions sheet"}
          </p>
        </div>
        <div className="flex items-center gap-2 self-start sm:self-auto">
          <button onClick={() => refetch()} disabled={isFetching}
            className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-semibold border-2 border-[#E5E7EB] bg-white text-[#555] hover:border-[#009f67]/50 transition-all disabled:opacity-50">
            <RefreshCw className={`w-4 h-4 ${isFetching ? "animate-spin" : ""}`} /> Refresh
          </button>
          {data?.canUpload && (
            <button onClick={() => setUploadOpen(true)}
              className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-bold text-white transition-all hover:opacity-90" style={{ background: GREEN }}>
              <Upload className="w-4 h-4" /> Upload this week&apos;s sheet
            </button>
          )}
        </div>
      </div>

      {data?.upload && ageDays > 8 && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          This sheet is {ageDays} days old. Logistics sends a new one every Friday, so dates may have moved.
        </div>
      )}

      {isLoading && (
        <div className="flex flex-col items-center justify-center py-20 gap-3">
          <RefreshCw className="w-8 h-8 animate-spin" style={{ color: GREEN }} />
          <p className="text-[#666]">Loading arrivals...</p>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-red-500 mt-0.5 shrink-0" />
            <div>
              <p className="font-bold text-red-800">Error loading arrivals</p>
              <p className="text-sm text-red-600 mt-1">{error.message}</p>
            </div>
          </div>
        </div>
      )}

      {data && !data.upload && (
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-[#d5d5d5] py-16 text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-full" style={{ background: `${GREEN}15` }}>
            <Ship className="h-8 w-8" style={{ color: GREEN }} />
          </div>
          <p className="font-medium text-[#666]">No positions sheet yet.</p>
          <p className="max-w-md text-sm text-[#888]">
            {data.canUpload
              ? "Upload the \"Updated Positions\" Excel that logistics sends on Fridays and the loads on the way show up here and on the stock cards."
              : "Logistics uploads the weekly positions sheet here; once they do, the loads on the way show up on this tab and on the stock cards."}
          </p>
        </div>
      )}

      {data?.upload && (
        <>
          {/* Filters */}
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#aaa]" />
              <Input placeholder="Search species, profile, size, reference..." value={search} onChange={e => setSearch(e.target.value)}
                className="pl-9 h-11 border-[#E5E7EB] focus:ring-[#009f67] focus:border-[#009f67]" />
            </div>
            <Select value={show} onValueChange={v => setShow(v as Show)}>
              <SelectTrigger className="w-full sm:w-48 h-11 border-[#E5E7EB]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="stock">Coming to stock</SelectItem>
                <SelectItem value="sold">Sold to customers</SelectItem>
                <SelectItem value="all">All loads</SelectItem>
              </SelectContent>
            </Select>
            <Select value={specie} onValueChange={setSpecie}>
              <SelectTrigger className="w-full sm:w-44 h-11 border-[#E5E7EB]"><SelectValue placeholder="Species" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All species</SelectItem>
                {species.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={destination} onValueChange={setDestination}>
              <SelectTrigger className="w-full sm:w-44 h-11 border-[#E5E7EB]"><SelectValue placeholder="Destination" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All destinations</SelectItem>
                {destinations.map(d => <SelectItem key={d} value={d}>{d}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          {/* Summary */}
          <div className="grid grid-cols-3 gap-4">
            <div className="bg-white rounded-xl border border-[#E5E7EB] p-4">
              <p className="text-xs font-black uppercase tracking-widest text-[#888] mb-1">Loads</p>
              <p className="text-3xl font-black text-[#1A1A1A]">{filtered.length}</p>
              <p className="text-xs text-[#888]">{fmtNum(containers, 1)} containers</p>
            </div>
            <div className="rounded-xl border p-4" style={{ borderColor: `${GREEN}40`, background: `${GREEN}10` }}>
              <p className="text-xs font-black uppercase tracking-widest mb-1" style={{ color: GREEN }}>≈ LF</p>
              <p className="text-3xl font-black text-[#1A1A1A]">{lf ? fmtNum(lf) : "—"}</p>
              <p className="text-xs text-[#888]">estimated from m³; NORX and tiles not counted</p>
            </div>
            <div className="bg-white rounded-xl border border-[#E5E7EB] p-4">
              <p className="text-xs font-black uppercase tracking-widest text-[#888] mb-1">Next arrival</p>
              <p className="text-3xl font-black text-[#1A1A1A]">{next ? fmtDate(next.eta) : "—"}</p>
              <p className="truncate text-xs text-[#888]">{next ? `${next.specie} · ${next.destination}` : ""}</p>
            </div>
          </div>

          {filtered.length === 0 && (
            <p className="py-12 text-center font-medium text-[#666]">No loads on the way with these filters.</p>
          )}

          {groups.map(g => (
            <section key={g.key} className="space-y-2">
              <div className="flex items-baseline gap-2">
                <h3 className={`text-xs font-black uppercase tracking-widest ${g.tone === "warn" ? "text-amber-700" : "text-[#888]"}`}>{g.label}</h3>
                <span className="text-xs text-[#aaa]">{g.loads.length}</span>
                {g.hint && <span className="text-xs text-amber-700">· {g.hint}</span>}
              </div>
              <div className="space-y-2">
                {g.loads.map(l => <LoadCard key={l.loadKey} load={l} />)}
              </div>
            </section>
          ))}

          {data.gone.length > 0 && (
            <section className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB]">
              <button onClick={() => setShowGone(v => !v)} className="flex w-full items-center justify-between px-4 py-3 text-left">
                <span className="text-sm font-bold text-[#555]">
                  {data.gone.length} load{data.gone.length === 1 ? "" : "s"} no longer on the sheet since {data.previous?.week ? `week ${data.previous.week}` : "the last one"}
                  <span className="ml-1 font-normal text-[#888]">· most have arrived; check Current Stock</span>
                </span>
                <ChevronDown className={`h-4 w-4 text-[#888] transition-transform ${showGone ? "rotate-180" : ""}`} />
              </button>
              {showGone && (
                <ul className="divide-y divide-[#eee] border-t border-[#E5E7EB] text-sm">
                  {data.gone.map(l => (
                    <li key={l.loadKey} className="flex flex-wrap justify-between gap-2 px-4 py-2 text-[#555]">
                      <span><b className="text-[#333]">{l.specie}</b> · {l.profile} · {l.nominalSize || l.measure}{l.forStock ? "" : ` · sold to ${l.directedTo}`}</span>
                      <span className="text-xs text-[#888]">ETA was {etaLabel(l)} · {l.destination} · ref {l.reference}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </>
      )}

      <UploadDialog open={uploadOpen} onOpenChange={setUploadOpen} />
    </div>
  );
}

function LoadCard({ load: l }: { load: ArrivalRow }) {
  const st = STATUS[l.statusKey];
  return (
    <div className={`rounded-xl border bg-white px-4 py-3 shadow-sm ${l.forStock ? "border-[#E5E7EB]" : "border-dashed border-[#d5d5d5] bg-[#fcfcfc]"}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-black text-sm text-[#1A1A1A]">{l.specie}</span>
            <span className="text-[#ccc]">·</span>
            <span className="text-sm text-[#555]">{l.profile.trim()}</span>
            {l.nominalSize && (
              <span className="text-xs font-mono font-bold px-2 py-0.5 rounded" style={{ background: `${GREEN}20`, color: INK }}>{l.nominalSize}</span>
            )}
            {l.isNew && <span className="rounded bg-[#1A1A1A] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">New</span>}
            {!l.forStock && (
              <span className="rounded bg-[#f1f1f1] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#666]" title="Directed to a customer: not coming to stock">
                Sold · {l.directedTo}
              </span>
            )}
          </div>
          <p className="text-xs text-[#888]">
            {l.measure && <>{l.measure} · </>}
            {l.m3 != null && <>{fmtNum(l.m3, 1)} m³</>}
            {l.estLf ? <> · ≈ {fmtNum(l.estLf)} LF</> : null}
            {l.containers != null && <> · {fmtContainers(l.containers)}</>}
            {l.reference && <> · ref {l.reference}</>}
          </p>
        </div>
        <div className="text-right">
          <p className="font-black text-base text-[#1A1A1A]">{etaLabel(l)}</p>
          {l.etaWas && (
            <p className="text-[11px] font-bold text-amber-700">was {fmtDate(l.etaWas)}</p>
          )}
          <p className="mt-0.5 flex items-center justify-end gap-1 text-xs text-[#555]">
            <MapPin className="h-3 w-3" style={{ color: GREEN }} /> {l.destination || "—"}
          </p>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
        <span className="rounded-full px-2 py-0.5 font-bold" style={{ background: st.bg, color: st.fg }}>{l.status || "No status"}</span>
        {l.statusWas && <span className="text-[#888]">was {l.statusWas}</span>}
        {l.etdText
          ? <span className="text-[#888]">leaves {l.etdText}</span>
          : l.etd && <span className="text-[#888]">{l.etd <= todayIso() ? "left" : "leaves"} {fmtDate(l.etd)}</span>}
      </div>
    </div>
  );
}

function UploadDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ArrivalsPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const reset = () => { setFile(null); setPreview(null); setErr(null); setBusy(false); if (input.current) input.current.value = ""; };

  const send = async (f: File, publish: boolean) => {
    setBusy(true); setErr(null);
    const body = new FormData();
    body.append("file", f);
    if (publish) body.append("publish", "1");
    try {
      const res = await fetch("/api/inventory/arrivals", { method: "POST", body, credentials: "include" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? `Upload failed (${res.status})`);
      return json as ArrivalsPreview;
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Upload failed");
      return null;
    } finally {
      setBusy(false);
    }
  };

  const choose = async (f: File | undefined) => {
    if (!f) return;
    setFile(f); setPreview(null);
    setPreview(await send(f, false));
  };

  const publish = async () => {
    if (!file) return;
    const done = await send(file, true);
    if (!done) return;
    toast.success(`Arrivals updated${done.week ? ` to week ${done.week}` : ""}: ${done.loads} loads, ${done.forStock} coming to stock.`);
    await qc.invalidateQueries({ queryKey: ["inventory-arrivals"] });
    reset();
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={o => { if (!o) reset(); onOpenChange(o); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Upload the positions sheet</DialogTitle>
          <DialogDescription>
            The &quot;Updated Positions&quot; Excel that logistics sends on Fridays. It replaces the current list; last week&apos;s is kept to show what changed.
          </DialogDescription>
        </DialogHeader>

        <label
          onDragOver={e => e.preventDefault()}
          onDrop={e => { e.preventDefault(); void choose(e.dataTransfer.files?.[0]); }}
          className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed border-[#d5d5d5] px-4 py-8 text-center hover:border-[#009f67]/60">
          <FileSpreadsheet className="h-8 w-8" style={{ color: GREEN }} />
          <span className="text-sm font-bold text-[#333]">{file ? file.name : "Drop the .xls here, or click to choose"}</span>
          <span className="text-xs text-[#888]">.xls or .xlsx, as logistics sends it</span>
          <input ref={input} type="file" accept=".xls,.xlsx,.xlsm" className="hidden" onChange={e => void choose(e.target.files?.[0])} />
        </label>

        {busy && !preview && <p className="flex items-center gap-2 text-sm text-[#666]"><RefreshCw className="h-4 w-4 animate-spin" /> Reading the sheet…</p>}
        {err && <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}

        {preview && (
          <div className="space-y-3 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4 text-sm">
            <p className="font-bold text-[#1A1A1A]">{preview.title || preview.fileName}</p>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[#555]">
              <span><Container className="mr-1 inline h-3.5 w-3.5" />{preview.loads} loads</span>
              <span>{preview.forStock} coming to stock ({fmtNum(preview.containersForStock, 1)} containers)</span>
              <span>{preview.newLoads} new since the last sheet</span>
              <span>{preview.etaChanged} with a new ETA</span>
              <span>{preview.gone} no longer listed</span>
            </div>
            {preview.warnings.length > 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                <p className="mb-1 font-bold">Check these rows (they&apos;ll still be published):</p>
                <ul className="list-disc space-y-0.5 pl-4">{preview.warnings.slice(0, 8).map(w => <li key={w}>{w}</li>)}</ul>
                {preview.warnings.length > 8 && <p className="mt-1">…and {preview.warnings.length - 8} more.</p>}
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => { reset(); onOpenChange(false); }}>Cancel</Button>
          <Button onClick={publish} disabled={!preview || busy} className="text-white" style={{ background: GREEN }}>
            {busy && preview ? "Publishing…" : "Publish"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
