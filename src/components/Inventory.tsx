"use client";

import { useState, useMemo } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useArrivals, useInventory } from "@/lib/api";
import { loadMatchesStock, matchesSearch, type ArrivalRow } from "@/lib/arrivals";
import Arrivals, { etaLabel, todayIso } from "@/components/inventory/Arrivals";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { RefreshCw, Package, Search, AlertCircle, MapPin, Database, Ship, ArrowRight } from "lucide-react";

const GOLD = "#009f67"; // GMX Forest Green (accent)
const BLACK = "#1A1A1A";

type LengthEntry = {
  lengthFt: number | null;
  pieces: number | null;
  stockLf: number;
};

type BranchStock = {
  branch: string;
  totalLF: number;
  lengths: LengthEntry[];
};

type InventoryItem = {
  specie: string;
  category: string;
  model: string;
  profile: string;
  size: string;
  branches: BranchStock[];
  totalLF: number;
  isUnmapped: boolean;
};

/** Inventory: what's in stock now, and (Arrivals) what's on the way. The tab is in the URL (?tab=arrivals). */
export default function Inventory() {
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const tab = params.get("tab") === "arrivals" ? "arrivals" : "stock";
  const [arrivalsSearch, setArrivalsSearch] = useState("");
  const { data: arrivals } = useArrivals();
  const onTheWay = (arrivals?.loads ?? []).filter(l => l.forStock);

  const go = (next: "stock" | "arrivals", search = "") => {
    setArrivalsSearch(search);
    router.replace(next === "arrivals" ? `${path}?tab=arrivals` : path, { scroll: false });
  };

  return (
    <div className="space-y-6">
      <nav aria-label="Inventory" className="flex w-full rounded-full border border-gray-200 bg-gray-100 p-1 sm:w-auto sm:self-start sm:inline-flex">
        {([
          { id: "stock", label: "Current Stock", icon: Package },
          { id: "arrivals", label: "Arrivals", icon: Ship, count: onTheWay.length },
        ] as const).map(x => {
          const on = tab === x.id;
          return (
            <button key={x.id} onClick={() => go(x.id)} aria-current={on ? "page" : undefined}
              className={`flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-4 py-2 text-xs font-black uppercase tracking-wide transition-all sm:flex-none sm:px-5 sm:text-sm ${
                on ? "bg-[#009f67] text-white shadow-sm" : "text-gray-500 hover:bg-white hover:text-gray-900"
              }`}>
              <x.icon className="h-4 w-4" /> {x.label}
              {"count" in x && x.count > 0 && (
                <span className={`rounded-full px-1.5 text-[10px] ${on ? "bg-white/25" : "bg-gray-200 text-gray-600"}`}>{x.count}</span>
              )}
            </button>
          );
        })}
      </nav>
      {tab === "arrivals"
        ? <Arrivals key={arrivalsSearch} initialSearch={arrivalsSearch} />
        : <CurrentStock onTheWay={onTheWay} onShowArrivals={search => go("arrivals", search)} />}
    </div>
  );
}

function CurrentStock({ onTheWay, onShowArrivals }: { onTheWay: ArrivalRow[]; onShowArrivals: (search: string) => void }) {
  const [filterCategory, setFilterCategory] = useState("all");
  const [filterSpecie, setFilterSpecie] = useState("all");
  const [filterModel, setFilterModel] = useState("all");
  const [filterProfile, setFilterProfile] = useState("all");
  const [filterSize, setFilterSize] = useState("all");
  const [filterBranch, setFilterBranch] = useState("all");
  const [filterSearch, setFilterSearch] = useState("");

  const { data, isLoading, error, refetch, isFetching } = useInventory();

  const filtered = useMemo(() => {
    if (!data?.items) return [] as InventoryItem[];
    return (data.items as InventoryItem[]).filter(item => {
      const matchCategory = filterCategory === "all" || item.category === filterCategory;
      const matchSpecie = filterSpecie === "all" || item.specie === filterSpecie;
      const matchModel = filterModel === "all" || item.model === filterModel;
      const matchProfile = filterProfile === "all" || item.profile === filterProfile;
      const matchSize = filterSize === "all" || item.size === filterSize;
      const search = filterSearch.toLowerCase();
      const matchSearch = !search ||
        item.specie.toLowerCase().includes(search) ||
        item.model.toLowerCase().includes(search) ||
        item.profile.toLowerCase().includes(search) ||
        item.size.toLowerCase().includes(search);
      const matchBranch = filterBranch === "all" ||
        item.branches.some(b => b.branch === filterBranch);
      return matchCategory && matchSpecie && matchModel && matchProfile && matchSize && matchSearch && matchBranch;
    });
  }, [data, filterCategory, filterSpecie, filterModel, filterProfile, filterSize, filterBranch, filterSearch]);

  const totalLF = useMemo(
    () =>
      filtered.reduce((sum, i) => {
        if (filterBranch === "all") return sum + i.totalLF;
        const b = i.branches.find(br => br.branch === filterBranch);
        return sum + (b?.totalLF ?? 0);
      }, 0),
    [filtered, filterBranch],
  );

  const today = todayIso();
  /** Loads coming to stock that restock a card (same species, size and profile), soonest first. */
  const arrivingFor = (item: InventoryItem) =>
    onTheWay.filter(l => loadMatchesStock(l, item)).sort((a, b) => (a.eta ?? "9").localeCompare(b.eta ?? "9"));
  const search = filterSearch.trim();
  const arrivingForSearch = search
    ? onTheWay.filter(l => matchesSearch(l, filterSearch))
    : [];

  const isSyncing = isFetching;
  const source = data?.source;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-black uppercase tracking-wide text-[#1A1A1A]">Current Stock</h2>
          <div className="flex items-center gap-2 mt-0.5">
            {source === "live" && (
              <span className="flex items-center gap-1 text-xs text-[#888]">
                <Database className="w-3 h-3" style={{ color: GOLD }} />
                Live · last changed{" "}
                {data?.lastUpdated
                  ? new Date(data.lastUpdated).toLocaleString("en-US", {
                      month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
                    })
                  : "—"}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <button
            onClick={() => refetch()}
            disabled={isSyncing}
            className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-semibold border-2 border-[#E5E7EB] bg-white text-[#555] hover:border-[#009f67]/50 transition-all disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${isFetching ? "animate-spin" : ""}`} />
            Refresh
          </button>

        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#aaa]" />
          <Input
            placeholder="Search by species, model, profile or size..."
            value={filterSearch}
            onChange={e => setFilterSearch(e.target.value)}
            className="pl-9 h-11 border-[#E5E7EB] focus:ring-[#009f67] focus:border-[#009f67]"
          />
        </div>
        <Select value={filterCategory} onValueChange={setFilterCategory}>
          <SelectTrigger className="w-full sm:w-44 h-11 border-[#E5E7EB] focus:ring-[#009f67] focus:border-[#009f67]">
            <SelectValue placeholder="Category" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All categories</SelectItem>
            {(data?.categories ?? []).map((c: string) => (
              <SelectItem key={c} value={c}>{c}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={filterSpecie} onValueChange={setFilterSpecie}>
          <SelectTrigger className="w-full sm:w-44 h-11 border-[#E5E7EB] focus:ring-[#009f67] focus:border-[#009f67]">
            <SelectValue placeholder="Species" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All species</SelectItem>
            {(data?.species ?? [])
              .filter((s: string) =>
                filterCategory === "all" ||
                ((data?.items as InventoryItem[] | undefined) ?? [])
                  .some(i => i.specie === s && i.category === filterCategory)
              )
              .map((s: string) => (
                <SelectItem key={s} value={s}>{s}</SelectItem>
              ))}
          </SelectContent>
        </Select>
        <Select value={filterModel} onValueChange={setFilterModel}>
          <SelectTrigger className="w-full sm:w-44 h-11 border-[#E5E7EB] focus:ring-[#009f67] focus:border-[#009f67]">
            <SelectValue placeholder="Model" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All models</SelectItem>
            {(data?.models ?? [])
              .filter((m: string) =>
                ((data?.items as InventoryItem[] | undefined) ?? []).some(i =>
                  i.model === m &&
                  (filterCategory === "all" || i.category === filterCategory) &&
                  (filterSpecie === "all" || i.specie === filterSpecie)
                )
              )
              .map((m: string) => (
                <SelectItem key={m} value={m}>{m}</SelectItem>
              ))}
          </SelectContent>
        </Select>
        <Select value={filterProfile} onValueChange={setFilterProfile}>
          <SelectTrigger className="w-full sm:w-44 h-11 border-[#E5E7EB] focus:ring-[#009f67] focus:border-[#009f67]">
            <SelectValue placeholder="Profile" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All profiles</SelectItem>
            {(data?.profiles ?? [])
              .filter((p: string) =>
                ((data?.items as InventoryItem[] | undefined) ?? []).some(i =>
                  i.profile === p &&
                  (filterCategory === "all" || i.category === filterCategory) &&
                  (filterSpecie === "all" || i.specie === filterSpecie) &&
                  (filterModel === "all" || i.model === filterModel) &&
                  (filterSize === "all" || i.size === filterSize)
                )
              )
              .map((p: string) => (
                <SelectItem key={p} value={p}>{p}</SelectItem>
              ))}
          </SelectContent>
        </Select>
        <Select value={filterSize} onValueChange={setFilterSize}>
          <SelectTrigger className="w-full sm:w-32 h-11 border-[#E5E7EB] focus:ring-[#009f67] focus:border-[#009f67]">
            <SelectValue placeholder="Size" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All sizes</SelectItem>
            {(data?.sizes ?? [])
              .filter((sz: string) =>
                ((data?.items as InventoryItem[] | undefined) ?? []).some(i =>
                  i.size === sz &&
                  (filterCategory === "all" || i.category === filterCategory) &&
                  (filterSpecie === "all" || i.specie === filterSpecie) &&
                  (filterModel === "all" || i.model === filterModel) &&
                  (filterProfile === "all" || i.profile === filterProfile)
                )
              )
              .map((sz: string) => (
                <SelectItem key={sz} value={sz}>{sz}</SelectItem>
              ))}
          </SelectContent>
        </Select>
        <Select value={filterBranch} onValueChange={setFilterBranch}>
          <SelectTrigger className="w-full sm:w-44 h-11 border-[#E5E7EB] focus:ring-[#009f67] focus:border-[#009f67]">
            <SelectValue placeholder="Location" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All locations</SelectItem>
            {(data?.branches ?? []).map((b: string) => (
              <SelectItem key={b} value={b}>{b}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Summary stats */}
      {!isLoading && !error && (
        <div className="grid grid-cols-3 gap-4">
          <div className="bg-white rounded-xl border border-[#E5E7EB] p-4">
            <p className="text-xs font-black uppercase tracking-widest text-[#888] mb-1">Products</p>
            <p className="text-3xl font-black" style={{ color: BLACK }}>{filtered.length}</p>
          </div>
          <div
            className="rounded-xl border p-4"
            style={{ borderColor: `${GOLD}40`, background: `${GOLD}10` }}
          >
            <p className="text-xs font-black uppercase tracking-widest mb-1" style={{ color: GOLD }}>Total LF</p>
            <p className="text-3xl font-black" style={{ color: BLACK }}>
              {totalLF.toLocaleString("en-US", { maximumFractionDigits: 0 })}
            </p>
          </div>
          <div className="bg-white rounded-xl border border-[#E5E7EB] p-4">
            <p className="text-xs font-black uppercase tracking-widest text-[#888] mb-1">Locations</p>
            <p className="text-3xl font-black" style={{ color: BLACK }}>
              {(data?.branches ?? []).length}
            </p>
          </div>
        </div>
      )}

      {/* Loading */}
      {isLoading && (
        <div className="flex flex-col items-center justify-center py-20 gap-3">
          <RefreshCw className="w-8 h-8 animate-spin" style={{ color: GOLD }} />
          <p className="text-[#666]">Loading inventory...</p>
        </div>
      )}

      {/* Error */}
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-red-500 mt-0.5 shrink-0" />
            <div>
              <p className="font-bold text-red-800">Error loading inventory</p>
              <p className="text-sm text-red-600 mt-1">{error.message}</p>
              <Button variant="outline" size="sm" onClick={() => refetch()} className="mt-3 border-red-300 text-red-700">
                Try again
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Empty */}
      {!isLoading && !error && filtered.length === 0 && (
        <div className="flex flex-col items-center justify-center py-16 gap-3">
          <div
            className="w-16 h-16 rounded-full flex items-center justify-center"
            style={{ background: `${GOLD}15` }}
          >
            <Package className="w-8 h-8" style={{ color: GOLD }} />
          </div>
          <p className="text-[#666] font-medium">No products found with the selected filters.</p>
          {arrivingForSearch.length > 0 && (
            <button onClick={() => onShowArrivals(filterSearch)}
              className="mt-1 flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-bold text-white hover:opacity-90" style={{ background: GOLD }}>
              <Ship className="h-4 w-4" />
              {arrivingForSearch.length} matching load{arrivingForSearch.length === 1 ? " is" : "s are"} on the way
              <ArrowRight className="h-4 w-4" />
            </button>
          )}
        </div>
      )}

      {/* Inventory cards */}
      {!isLoading && !error && filtered.length > 0 && (
        <div className="space-y-3">
          {filtered.map((item, idx) => {
            const visibleBranches = filterBranch === "all"
              ? item.branches
              : item.branches.filter(b => b.branch === filterBranch);
            const visibleLF = visibleBranches.reduce((s, b) => s + b.totalLF, 0);
            const arriving = arrivingFor(item);

            return (
              <div key={idx} className="bg-white rounded-xl border border-[#E5E7EB] overflow-hidden shadow-sm">
                {/* Product header */}
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-[#E5E7EB] bg-[#F9FAFB]">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-black text-sm text-[#1A1A1A]">{item.specie}</span>
                    {item.isUnmapped && (
                      <span
                        title="Not in dictionary — showing raw Spruce fields"
                        className="text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded bg-amber-100 text-amber-700"
                      >
                        ⚠ unmapped
                      </span>
                    )}
                    {item.model && (
                      <>
                        <span className="text-[#ccc]">·</span>
                        <span className="text-sm text-[#555]">{item.model}</span>
                      </>
                    )}
                    {item.profile && (
                      <>
                        <span className="text-[#ccc]">·</span>
                        <span className="text-sm text-[#555]">{item.profile}</span>
                      </>
                    )}
                    {item.size && (
                      <>
                        <span className="text-[#ccc]">·</span>
                        <span
                          className="text-xs font-mono font-bold px-2 py-0.5 rounded"
                          style={{ background: `${GOLD}20`, color: "#00704a" }}
                        >
                          {item.size}
                        </span>
                      </>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs text-[#888]">Total:</span>
                    <span className="font-black text-base" style={{ color: GOLD }}>
                      {visibleLF.toLocaleString("en-US", { maximumFractionDigits: 0 })} LF
                    </span>
                  </div>
                </div>

                {/* Loads on the way for this product (Arrivals) */}
                {arriving.length > 0 && (
                  <button onClick={() => onShowArrivals(`${arriving[0].specie} ${arriving[0].nominalSize}`)}
                    className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 border-b border-[#E5E7EB] bg-[#eef5ff] px-4 py-2 text-left text-xs text-[#1f5fd0] hover:bg-[#e3eeff]">
                    <span className="flex items-center gap-1 font-black uppercase tracking-wide"><Ship className="h-3.5 w-3.5" /> Arriving</span>
                    {arriving.slice(0, 3).map(l => (
                      <span key={l.loadKey} className={l.eta && !l.etaApprox && l.eta < today ? "text-amber-700" : ""}>
                        <b>{etaLabel(l)}</b> · {l.destination}
                        {l.estLf ? ` · ≈${l.estLf.toLocaleString("en-US")} LF` : l.containers ? ` · ${l.containers.toFixed(1)} cont.` : ""}
                      </span>
                    ))}
                    {arriving.length > 3 && <span>+{arriving.length - 3} more</span>}
                  </button>
                )}

                {/* Branch rows */}
                <div className="divide-y divide-[#F9FAFB]">
                  {visibleBranches
                    .sort((a, b) => b.totalLF - a.totalLF)
                    .map((branch, bi) => {
                      // Keep entries with EITHER a real length OR positive pieces — without
                      // this, tile SKUs (lf_per_piece=0 → lengthFt=null) get their piece
                      // counts hidden even when there's substantial inventory.
                      const sortedLengths = branch.lengths
                        ? [...branch.lengths]
                            .filter(l => l.lengthFt != null || (l.pieces ?? 0) > 0)
                            .sort((a, b) => (b.lengthFt ?? 0) - (a.lengthFt ?? 0))
                        : [];
                      const branchLF = branch.lengths
                        ? branch.lengths.reduce((s, l) => s + l.stockLf, 0)
                        : branch.totalLF;

                      return (
                        <div key={bi}>
                          {/* Branch name + total LF */}
                          <div className="flex items-center justify-between px-4 py-2.5">
                            <div className="flex items-center gap-2">
                              <MapPin className="w-3.5 h-3.5 shrink-0" style={{ color: GOLD }} />
                              <span className="text-sm font-bold text-[#333]">{branch.branch}</span>
                            </div>
                            <span className="text-sm font-black" style={{ color: BLACK }}>
                              {branchLF.toLocaleString("en-US", { maximumFractionDigits: 0 })} LF
                            </span>
                          </div>

                          {/* Per-length rows — always visible */}
                          {sortedLengths.length > 0 && (
                            <div className="px-4 pb-3 space-y-1">
                              {sortedLengths.map((l, li) => (
                                <div
                                  key={li}
                                  className="flex items-center justify-between pl-5 py-1 rounded-lg text-xs"
                                  style={{ background: `${GOLD}06` }}
                                >
                                  <div className="flex items-center gap-3">
                                    <span
                                      className="font-black text-sm w-8 text-right"
                                      style={{ color: l.lengthFt != null ? BLACK : "#bbb" }}
                                    >
                                      {l.lengthFt != null ? `${l.lengthFt}'` : "—"}
                                    </span>
                                    {l.pieces != null && (
                                      <span className="text-[#888]">
                                        {l.pieces.toLocaleString("en-US")} pcs
                                      </span>
                                    )}
                                  </div>
                                  <span className="font-black pr-2" style={{ color: l.stockLf > 0 ? GOLD : "#bbb" }}>
                                    {l.stockLf > 0 ? `${l.stockLf.toLocaleString("en-US")} LF` : "—"}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
