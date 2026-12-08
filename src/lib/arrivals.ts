/**
 * Arrivals: the loads we bought that are on their way, from logistics' weekly "Updated Positions" sheet
 * (Asser sends it on Fridays). Pure code shared by the server (parsing an upload) and the Inventory page
 * (grouping, matching an arriving load to a stock card).
 *
 * The sheet, one row per load:
 *   UPDATED POSITIONS - WEEK 48
 *   (totals row)
 *   SPECIE | TYPE | PROFILE | MEASURE (mm) | NOMINAL SIZE | M³ | 40' | REFERENCE | DIRECTED TO: | (Sale/-) | DESTINY | ETD | ETA | STATUS
 * Columns are found by their header text, so a reordered or extra column doesn't break the import.
 */

export type ArrivalStatus = "on_the_way" | "released" | "awaiting_booking" | "on_hold" | "other";

export type ArrivalLoad = {
  line: number;            // row in the sheet (1-based), for "check row 12"
  loadKey: string;         // same load across weeks: reference + species + profile + measure
  specie: string;
  woodType: string;        // TW (Thermowood) · KD (kiln-dried hardwood) · NX (NORX)
  profile: string;
  measure: string;         // "19 x 140 x 7' à 16'"
  nominalSize: string;     // "1x6"
  m3: number | null;
  containers: number | null; // 40' containers; a shared container is a fraction
  reference: string;
  directedTo: string;      // "Inventory" or the customer
  forStock: boolean;       // directed to Inventory (not already sold to a customer)
  destination: string;     // port / city
  etd: string | null;      // ISO date (departure)
  etdText: string | null;  // when the sheet has words instead of a date ("Dezembro")
  eta: string | null;      // ISO date (arrival); for a month name, the 1st of that month
  etaText: string | null;
  etaApprox: boolean;      // eta comes from a month name, not a date
  status: string;          // as written
  statusKey: ArrivalStatus;
  estLf: number | null;    // ≈ linear feet, from m³ and the board's thickness × width
};

export type ParsedArrivals = { week: number | null; title: string; loads: ArrivalLoad[]; warnings: string[] };

type Cell = string | number | boolean | Date | null | undefined;

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const text = (c: Cell) => (c == null ? "" : c instanceof Date ? c.toISOString().slice(0, 10) : String(c)).replace(/\s+/g, " ").trim();
const num = (c: Cell): number | null => {
  if (typeof c === "number" && Number.isFinite(c)) return c;
  const s = text(c).replace(",", ".");
  return s && /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
};

/** Excel serial day (1900 date system) → ISO date. */
export function excelSerialToIso(serial: number): string {
  return new Date(Math.round((serial - 25569) * 86400000)).toISOString().slice(0, 10);
}

const MONTHS: Record<string, number> = {
  january: 1, janeiro: 1, enero: 1, jan: 1, february: 2, fevereiro: 2, febrero: 2, feb: 2, fev: 2,
  march: 3, marco: 3, marzo: 3, mar: 3, april: 4, abril: 4, apr: 4, abr: 4, may: 5, maio: 5, mayo: 5, mai: 5,
  june: 6, junho: 6, junio: 6, jun: 6, july: 7, julho: 7, julio: 7, jul: 7, august: 8, agosto: 8, aug: 8, ago: 8,
  september: 9, setembro: 9, septiembre: 9, sep: 9, set: 9, october: 10, outubro: 10, octubre: 10, oct: 10, out: 10,
  november: 11, novembro: 11, noviembre: 11, nov: 11, december: 12, dezembro: 12, diciembre: 12, dec: 12, dez: 12, dic: 12,
};

/**
 * A date cell: an Excel serial, a Date, "12/18/2026" / "2026-12-18", or a month name in pt/en/es
 * ("Dezembro", "January"), which becomes the 1st of the next such month on or after `today`.
 */
export function parseSheetDate(c: Cell, today: Date): { iso: string | null; text: string | null; approx: boolean } {
  if (c instanceof Date) return { iso: c.toISOString().slice(0, 10), text: null, approx: false };
  if (typeof c === "number" && c > 30000 && c < 80000) return { iso: excelSerialToIso(c), text: null, approx: false };
  const s = text(c);
  if (!s || s === "-") return { iso: null, text: null, approx: false };
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return { iso: `${m[1]}-${m[2]}-${m[3]}`, text: null, approx: false };
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/); // US style, as Excel shows it to the US team
  if (m) {
    const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    return { iso: `${y}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`, text: null, approx: false };
  }
  const month = MONTHS[fold(s).replace(/[^a-z]/g, "")];
  if (month) {
    const y = today.getUTCFullYear() + (month < today.getUTCMonth() + 1 ? 1 : 0);
    return { iso: `${y}-${String(month).padStart(2, "0")}-01`, text: s, approx: true };
  }
  return { iso: null, text: s, approx: false };
}

export function statusKey(status: string): ArrivalStatus {
  const s = fold(status);
  if (s.includes("hold")) return "on_hold";
  if (s.includes("released")) return "released";
  if (s.includes("booking")) return "awaiting_booking";
  if (s.includes("way") || s.includes("transit") || s.includes("sailed")) return "on_the_way";
  return "other";
}

/** ≈ linear feet: "19 x 140 x 7' à 16'" is a 19 × 140 mm board, so 1 m³ ≈ 1 / (0.019 × 0.140) m ≈ 1,233 LF. */
export function estimateLf(measure: string, m3: number | null): number | null {
  if (!m3 || m3 <= 0) return null;
  const m = measure.match(/^\s*(\d+(?:[.,]\d+)?)\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*[x×]/i);
  if (!m) return null; // NORX ("-"), tiles ("38mm x 24\" x 24\"")
  const t = Number(m[1].replace(",", ".")), w = Number(m[2].replace(",", "."));
  if (t < 8 || w < 30 || t > 300 || w > 400) return null;
  return Math.round(m3 / ((t / 1000) * (w / 1000)) / 0.3048);
}

const HEADERS: Record<string, (h: string) => boolean> = {
  specie: h => h.startsWith("specie") || h === "species" || h === "especie",
  type: h => h === "type" || h === "tipo",
  profile: h => h.startsWith("profile") || h.startsWith("perfil"),
  measure: h => h.startsWith("measure") || h.startsWith("medida"),
  nominal: h => h.startsWith("nominal"),
  m3: h => h === "m3" || h === "m³" || h === "m 3",
  containers: h => /^40/.test(h) || h.includes("container"),
  reference: h => h.startsWith("reference") || h.startsWith("ref") || h.startsWith("pedido"),
  directed: h => h.startsWith("directed") || h.startsWith("destinado"),
  destination: h => h.startsWith("destin") && !h.startsWith("destinado"),
  etd: h => h === "etd",
  eta: h => h === "eta",
  status: h => h === "status" || h === "situacao",
};

/** Rows of the sheet (as arrays of cells) → loads. `today` dates month-name ETAs and is the upload day. */
export function parseArrivalRows(rows: Cell[][], today = new Date()): ParsedArrivals {
  const warnings: string[] = [];
  const headerIdx = rows.findIndex(r => r.some(c => HEADERS.specie(fold(text(c)))) && r.some(c => fold(text(c)) === "eta"));
  if (headerIdx < 0) throw new Error("This doesn't look like the Updated Positions sheet: no header row with SPECIE … ETA.");

  const title = rows.slice(0, headerIdx).map(r => r.map(text).find(Boolean) ?? "").find(Boolean) ?? "";
  const wm = fold(title).match(/(?:week|semana|wk)\s*(\d{1,2})/);
  const week = wm ? Number(wm[1]) : null;

  const header = rows[headerIdx].map(c => fold(text(c)).replace(/:$/, ""));
  const col: Record<string, number> = {};
  for (const [k, test] of Object.entries(HEADERS)) {
    const i = header.findIndex(h => h && test(h));
    if (i >= 0) col[k] = i;
  }
  for (const k of ["specie", "profile", "eta"]) if (col[k] == null) throw new Error(`The sheet has no ${k.toUpperCase()} column.`);
  // "DIRECTED TO:" spans two columns: the customer, then "Sale" / "-".
  const saleCol = col.directed != null && !header[col.directed + 1] ? col.directed + 1 : null;

  const get = (r: Cell[], k: string) => (col[k] == null ? "" : text(r[col[k]]));
  const loads: ArrivalLoad[] = [];
  const seen = new Map<string, number>();
  for (let i = headerIdx + 1; i < rows.length; i++) {
    const r = rows[i];
    const specie = get(r, "specie");
    if (!specie || /^total/i.test(specie)) continue;
    const profile = get(r, "profile"), measure = get(r, "measure"), reference = get(r, "reference").replace(/\.0$/, "");
    const directedTo = get(r, "directed");
    const sale = saleCol != null ? fold(text(r[saleCol])) : "";
    const forStock = fold(directedTo).startsWith("inventor") || fold(directedTo) === "estoque" || (!directedTo && sale !== "sale");
    const etd = parseSheetDate(col.etd != null ? r[col.etd] : null, today);
    const eta = parseSheetDate(r[col.eta], today);
    const status = get(r, "status");
    const m3 = col.m3 != null ? num(r[col.m3]) : null;
    if (!eta.iso && !eta.text) warnings.push(`Row ${i + 1} (${specie}, ref ${reference || "?"}) has no ETA.`);
    else if (!eta.iso) warnings.push(`Row ${i + 1} (${specie}, ref ${reference || "?"}): couldn't read the ETA "${eta.text}".`);

    const baseKey = fold([reference, specie, profile, measure].join("|"));
    const n = (seen.get(baseKey) ?? 0) + 1;
    seen.set(baseKey, n);
    loads.push({
      line: i + 1, loadKey: n > 1 ? `${baseKey}#${n}` : baseKey,
      specie, woodType: get(r, "type"), profile, measure, nominalSize: get(r, "nominal").replace(/^-$/, ""),
      m3, containers: col.containers != null ? num(r[col.containers]) : null, reference,
      directedTo, forStock, destination: get(r, "destination"),
      etd: etd.iso, etdText: etd.approx || !etd.iso ? etd.text : null,
      eta: eta.iso, etaText: eta.approx || !eta.iso ? eta.text : null, etaApprox: eta.approx,
      status, statusKey: statusKey(status),
      estLf: estimateLf(measure, m3),
    });
  }
  if (loads.length === 0) throw new Error("The sheet has the headers but no loads under them.");
  return { week, title, loads, warnings };
}

// ── Week over week ────────────────────────────────────────────────────────────

export type LoadChange = { isNew: boolean; etaWas: string | null; statusWas: string | null };

/** What changed for each load since the previous sheet, and which loads are no longer listed (arrived or cancelled). */
export function diffArrivals<T extends Pick<ArrivalLoad, "loadKey" | "eta" | "status">>(current: T[], previous: T[] | null) {
  const prev = new Map((previous ?? []).map(l => [l.loadKey, l]));
  const changes = new Map<string, LoadChange>();
  for (const l of current) {
    const p = prev.get(l.loadKey);
    changes.set(l.loadKey, {
      isNew: previous != null && !p,
      etaWas: p && p.eta !== l.eta ? p.eta : null,
      statusWas: p && fold(p.status) !== fold(l.status) ? p.status : null,
    });
  }
  const keys = new Set(current.map(l => l.loadKey));
  const gone = (previous ?? []).filter(l => !keys.has(l.loadKey));
  return { changes, gone };
}

// ── Matching an arriving load to a stock card ─────────────────────────────────

/** Species as one token, for "Ipê" = "IPE", "Scandinavian Pine" = "Maximo Thermo Scandinavian Pine". */
export function speciesToken(s: string): string {
  const f = fold(s);
  for (const [needle, token] of [
    ["accoya", "accoya"], ["radiata", "radiata"], ["ayous", "ayous"], ["scandinavian", "pine"], ["pine", "pine"],
    ["ash", "ash"], ["ipe", "ipe"], ["garapa", "garapa"], ["cumaru", "cumaru"], ["massaranduba", "massaranduba"],
    ["angelim", "angelim"], ["tigerwood", "tigerwood"], ["norx", "norx"], ["bullet", "bulletwood"], ["balata", "bulletwood"],
  ] as const) if (f.includes(needle)) return token;
  return f;
}

/** Profile as a set of tokens: "Vjoint - Nickel Gap" = "VJoint - Nickel Gap"; "S4S E4E - End Match" ≠ "S4S E4E". */
export function profileTokens(p: string): string[] {
  const f = fold(p).replace(/[^a-z0-9]/g, " ").replace(/\s+/g, " ").trim();
  const t = new Set<string>();
  if (f.includes("nickel")) t.add("nickel");
  if (/\bv ?joint\b|vjoint/.test(f)) t.add("vjoint");
  if (f.includes("s4s")) t.add("s4s");
  if (f.includes("end match")) t.add("endmatch");
  if (f.includes("tile")) t.add("tile");
  if (f.includes("deck") && !f.includes("tile")) t.add("deck");
  if (f.includes("square back") || f.includes("sq back")) t.add("squareback");
  if (f.includes("fluted")) t.add("fluted");
  if (f.includes("3 sides clear") || f.includes("three sides")) t.add("3sides");
  if (f.includes("burn block")) t.add("burnblock");
  if (f.includes("shiplap")) t.add("shiplap");
  if (f.includes("tongue") || /\bt ?g\b/.test(f)) t.add("tg");
  return [...t].sort();
}

const sizeToken = (s: string) => fold(s).replace(/\s*[x×]\s*/g, "x").replace(/\s+/g, "");

/** Does an arriving load restock this stock card? Same species, nominal size and profile. */
export function loadMatchesStock(
  load: Pick<ArrivalLoad, "specie" | "profile" | "nominalSize">,
  item: { specie: string; model: string; profile: string; size: string },
): boolean {
  if (!load.nominalSize || sizeToken(load.nominalSize) !== sizeToken(item.size)) return false;
  if (speciesToken(load.specie) !== speciesToken(item.specie)) return false;
  const a = profileTokens(load.profile);
  const b = profileTokens(`${item.model} ${item.profile}`);
  // Burn block / 3 sides clear are finishes of the same board, and logistics writes "Nickel Gap" for the
  // "VJoint - Nickel Gap" board: ignore those tokens when only one side names them.
  const optional = (x: string, t: string[]) => x === "burnblock" || x === "3sides" || (x === "vjoint" && t.includes("nickel"));
  const core = (t: string[], other: string[]) => t.filter(x => !(optional(x, t) && !other.includes(x)));
  const ca = core(a, b), cb = core(b, a);
  return ca.length > 0 && ca.length === cb.length && ca.every(x => cb.includes(x));
}

/** Every word of the search appears somewhere in the load ("ipe 5/4x6" finds Ipê 5/4x6), accents ignored. */
export function matchesSearch(
  l: Pick<ArrivalLoad, "specie" | "profile" | "nominalSize" | "measure" | "reference" | "destination" | "directedTo">,
  search: string,
): boolean {
  const words = fold(search).split(" ").filter(Boolean);
  if (!words.length) return true;
  const hay = fold([l.specie, l.profile, l.nominalSize, l.measure, l.reference, l.destination, l.directedTo].join(" "));
  return words.every(w => hay.includes(w));
}

/** "Mon" of the ISO week an ISO date falls in, for grouping loads by arrival week. */
export function weekStart(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
}

// ── API shapes ────────────────────────────────────────────────────────────────

export type ArrivalUploadInfo = {
  id: string;
  week: number | null;
  title: string;
  fileName: string;
  source: "upload" | "email";
  uploadedByName: string;
  loadCount: number;
  createdAt: string;
};

export type ArrivalRow = ArrivalLoad & LoadChange;

export type ArrivalsResponse = {
  upload: ArrivalUploadInfo | null;
  previous: ArrivalUploadInfo | null;
  loads: ArrivalRow[];
  gone: ArrivalLoad[];   // on the previous sheet, not on this one: arrived (or cancelled)
  canUpload: boolean;
};

/** What an upload would change, shown before publishing (and returned after). */
export type ArrivalsPreview = {
  week: number | null;
  title: string;
  fileName: string;
  loads: number;
  forStock: number;
  containersForStock: number;
  newLoads: number;
  etaChanged: number;
  gone: number;
  warnings: string[];
  published: boolean;
};
