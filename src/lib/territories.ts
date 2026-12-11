/**
 * Retail (end-customer) pricing by territory.
 *
 * Maximo sells B2B (distributor → dealer → customer), but leads from our national campaigns are quoted
 * internally. Those ballpark prices follow the customer's local distributor, picked from the ZIP code:
 *
 *   - Hardwoods (CA, AZ, WA, OR, HI, MT): Hardwoods' "US West Price Sheet" (May 2026), Suggested Retail column.
 *     Products not on their sheet get the same margin Hardwoods applies (≈ our distributor price × 1.94,
 *     fixed = random × 1.25, like their sheet). Pre-finish $2.20/LF, any type ($4.15/LF in Arizona), texture $1.50/LF.
 *   - Russin (New England, NY, NJ, PA, DE, MD, DC, and Virginia up to Charlottesville): our distributor price
 *     with the biggest margins they allow, 25% distributor and 30% dealer (÷ 0.75 ÷ 0.70), which leaves about
 *     5% to negotiate. Fixed = random ÷ 0.75, as on our own list. Pre-finish $2.20/LF, any type.
 *   - Michigan and Texas: we may not send pricing. Quotes are blocked.
 *   - Everywhere else (Capital Lumber in Utah included): our standard list.
 *
 * Square Back profiles are being discontinued: they keep the standard price in every territory (leftover stock).
 *
 * Quotes created before ZIP pricing started (up to 11 Dec 2026) were already sent: editing them keeps the
 * standard pricing and asks for no ZIP.
 */

export type TerritoryId = "standard" | "hardwoods" | "russin" | "blocked";

export type Territory = {
  id: TerritoryId;
  /** Short name for the page and saved quotes. */
  name: string;
  /** What the rep sees under the ZIP. */
  note: string;
};

export const TERRITORIES: Record<TerritoryId, Territory> = {
  standard: {
    id: "standard",
    name: "Standard pricing",
    note: "Standard Maximo end-customer pricing.",
  },
  hardwoods: {
    id: "hardwoods",
    name: "Hardwoods territory",
    note: "Prices follow Hardwoods' US West price sheet (Suggested Retail). Products not on their sheet use the same margin. Pre-finish $2.20/LF ($4.15/LF in Arizona), texture $1.50/LF.",
  },
  russin: {
    id: "russin",
    name: "Russin territory",
    note: "This price uses the highest distributor and dealer margins and leaves about 5% room to negotiate.",
  },
  blocked: {
    id: "blocked",
    name: "No pricing allowed",
    note: "We can't send pricing to Michigan or Texas. Hand this lead to the local dealer without prices.",
  },
};

export const HARDWOODS_STATES = ["CA", "AZ", "WA", "OR", "HI", "MT"];
export const RUSSIN_STATES = ["ME", "NH", "VT", "MA", "RI", "CT", "NY", "NJ", "PA", "DE", "MD", "DC"];
/** Virginia only up to Charlottesville: Northern VA (201xx, 220xx–229xx). Richmond and south are standard. */
export const RUSSIN_VA_ZIP3 = ["201", "220", "221", "222", "223", "224", "225", "226", "227", "228", "229"];
export const BLOCKED_STATES = ["MI", "TX"];

// ── ZIP → state ───────────────────────────────────────────────────────────────
// First three digits of a ZIP code → state (USPS ranges). Territories, AE/AP/AA military and unused prefixes
// are left out, so they come back as "not recognized".
const ZIP3_RANGES: [number, number, string][] = [
  [5, 5, "NY"], [10, 27, "MA"], [28, 29, "RI"], [30, 38, "NH"], [39, 49, "ME"], [50, 54, "VT"], [55, 55, "MA"],
  [56, 59, "VT"], [60, 69, "CT"], [70, 89, "NJ"], [100, 149, "NY"], [150, 196, "PA"], [197, 199, "DE"],
  [200, 200, "DC"], [201, 201, "VA"], [202, 205, "DC"], [206, 219, "MD"], [220, 246, "VA"], [247, 268, "WV"],
  [270, 289, "NC"], [290, 299, "SC"], [300, 319, "GA"], [320, 339, "FL"], [341, 349, "FL"], [350, 369, "AL"],
  [370, 385, "TN"], [386, 397, "MS"], [398, 399, "GA"], [400, 427, "KY"], [430, 459, "OH"], [460, 479, "IN"],
  [480, 499, "MI"], [500, 528, "IA"], [530, 549, "WI"], [550, 567, "MN"], [569, 569, "DC"], [570, 577, "SD"],
  [580, 588, "ND"], [590, 599, "MT"], [600, 629, "IL"], [630, 658, "MO"], [660, 679, "KS"], [680, 693, "NE"],
  [700, 715, "LA"], [716, 729, "AR"], [730, 732, "OK"], [733, 733, "TX"], [734, 749, "OK"], [750, 799, "TX"],
  [800, 816, "CO"], [820, 831, "WY"], [832, 838, "ID"], [840, 847, "UT"], [850, 865, "AZ"], [870, 884, "NM"],
  [885, 885, "TX"], [889, 898, "NV"], [900, 961, "CA"], [967, 968, "HI"], [970, 979, "OR"], [980, 994, "WA"],
  [995, 999, "AK"],
];

/** "02134", "02134-1234" or " 2134 " → "02134"; anything else → null. */
export function cleanZip(raw: string | null | undefined): string | null {
  const m = /^\s*(\d{5})(?:-?\d{4})?\s*$/.exec(raw ?? "");
  return m ? m[1] : null;
}

export function stateForZip(zip: string | null | undefined): string | null {
  const z = cleanZip(zip);
  if (!z) return null;
  const n = Number(z.slice(0, 3));
  return ZIP3_RANGES.find(([lo, hi]) => n >= lo && n <= hi)?.[2] ?? null;
}

/** The territory for a ZIP, or null when it isn't a US ZIP we recognize. */
export function territoryForZip(zip: string | null | undefined): { zip: string; state: string; territory: TerritoryId } | null {
  const z = cleanZip(zip);
  const state = stateForZip(z);
  if (!z || !state) return null;
  const territory: TerritoryId =
    BLOCKED_STATES.includes(state) ? "blocked"
    : HARDWOODS_STATES.includes(state) ? "hardwoods"
    : RUSSIN_STATES.includes(state) || (state === "VA" && RUSSIN_VA_ZIP3.includes(z.slice(0, 3))) ? "russin"
    : "standard";
  return { zip: z, state, territory };
}

// ── Prices ────────────────────────────────────────────────────────────────────

/** Hardwoods' Suggested Retail ÷ our distributor random-length price, across the products on both lists (median). */
export const HARDWOODS_MULTIPLIER = 1.94;
/** Hardwoods' fixed (specified) length ÷ random length, across their sheet (median). */
export const HARDWOODS_FIXED_MULTIPLIER = 1.25;
/** Russin: 25% distributor margin, then 30% dealer margin. */
export const RUSSIN_MULTIPLIER = 1 / 0.75 / 0.7;
/** Our own list: fixed = random ÷ 0.75. */
export const STANDARD_FIXED_DIVISOR = 0.75;

const r2 = (n: number) => Math.round(n * 100) / 100;

/** "V JOINT / NICKEL GAP (OPX)" and "V Joint/Nickel Gap - OPX" → "V JOINT/NICKEL GAP OPX". */
const norm = (s: string) =>
  s.toUpperCase().replace(/[()]/g, " ").replace(/\s*([/X])\s*/g, "$1").replace(/\s+-\s+/g, " ").replace(/\s+/g, " ").trim();
const key = (species: string, size: string, profile: string) => `${norm(species)}|${norm(size)}|${norm(profile)}`;

/** Hardwoods US West Price Sheet (May 2026), Suggested Retail per LF: [random length, specified length]. */
const HARDWOODS_LIST: [species: string, size: string, profile: string, rl: number, fixed: number][] = [
  // Siding / decking
  ["AYOUS", "1 x 6", "V JOINT / NICKEL GAP", 5.20, 6.55],                         // Ayous T&G Reversible
  ["AYOUS", "1 x 6", "V JOINT / NICKEL GAP - BURN BLOCK", 7.00, 8.67],            // … w/ Burn Block
  ["AYOUS BURNBLOCK", "1 x 6", "V JOINT / NICKEL GAP - BURN BLOCK", 7.00, 8.67],
  ["AYOUS", "1 x 6", "FLUTED #5", 5.95, 7.40],                                    // Ayous T&G Fluted
  ["CLEAR RADIATA", "1 x 6", "NICKEL GAP (OPX)", 5.05, 6.35],                     // Radiata Pine T&G N-GAP
  ["CLEAR RADIATA", "1 x 6", "NICKEL GAP - OPX", 5.05, 6.35],
  ["ASH", "1 x 6 Plus", "SQUARE S4S E4E - END MATCH", 8.20, 10.35],               // 3/4" x 5-1/2" End Matched
  ["ASH", "5/4 x 6", "SQUARE S4S E4E - END MATCH", 9.75, 12.20],                  // 1" x 5-1/2" End Matched
  ["SCANDINAVIAN", "1 x 6", "V JOINT / NICKEL GAP", 3.10, 3.89],                  // Scandinavian Pine T&G
  // Trim: Ayous S4S E4E
  ["AYOUS", "1 x 4", "SQUARE S4S E4E", 3.35, 4.20],
  ["AYOUS", "1 x 6", "SQUARE S4S E4E", 5.19, 6.55],
  ["AYOUS", "1 x 8", "SQUARE S4S E4E", 7.85, 9.80],
  ["AYOUS", "1 x 10", "SQUARE S4S E4E", 11.85, 14.85],
  ["AYOUS", "1 x 12", "SQUARE S4S E4E", 15.40, 19.25],
  ["AYOUS", "2 x 2", "SQUARE S4S E4E", 4.45, 5.55],
  ["AYOUS", "2 x 4", "SQUARE S4S E4E", 8.45, 10.60],
  ["AYOUS", "2 x 6", "SQUARE S4S E4E", 13.55, 16.85],
];
const HARDWOODS_PRICES = new Map(HARDWOODS_LIST.map(([s, z, p, rl, fixed]) => [key(s, z, p), { rl, fixed }]));

/** What a product needs for territory pricing. */
export type PricedProduct = {
  species: string;
  nominalSize: string;
  profile: string;
  /** Standard end-customer prices. */
  priceRL: number;
  priceFixed: number;
  /** Our distributor random-length price (the base of every margin). */
  priceDist?: number | null;
};

export type TerritoryPrice = {
  rl: number;
  fixed: number;
  /** Where it came from, shown next to the price. */
  source: "standard" | "hardwoods_list" | "hardwoods_margin" | "russin_margin" | "square_back";
};

const isSquareBack = (profile: string) => /SQUARE\s*BACK/i.test(profile);

/** End-customer price per LF in a territory, or null where we may not price (blocked). */
export function territoryPrice(p: PricedProduct, territory: TerritoryId): TerritoryPrice | null {
  if (territory === "blocked") return null;
  const standard: TerritoryPrice = { rl: p.priceRL, fixed: p.priceFixed, source: "standard" };
  if (territory === "standard") return standard;
  if (isSquareBack(p.profile)) return { ...standard, source: "square_back" };
  const base = p.priceDist && p.priceDist > 0 ? p.priceDist : null;
  if (territory === "hardwoods") {
    const listed = HARDWOODS_PRICES.get(key(p.species, p.nominalSize, p.profile));
    if (listed) return { ...listed, source: "hardwoods_list" };
    if (!base) return standard;
    const rl = r2(base * HARDWOODS_MULTIPLIER);
    return { rl, fixed: r2(rl * HARDWOODS_FIXED_MULTIPLIER), source: "hardwoods_margin" };
  }
  if (!base) return standard;
  const rl = r2(base * RUSSIN_MULTIPLIER);
  return { rl, fixed: r2(rl / STANDARD_FIXED_DIVISOR), source: "russin_margin" };
}

/**
 * Pre-finish color price per LF in a territory (standard: the option's own price).
 * Hardwoods and Russin: $2.20 for any type, except Arizona at Hardwoods' $4.15.
 */
export function preFinishColorPrice(standardPrice: number, territory: TerritoryId, state?: string | null): number {
  if (territory === "hardwoods") return state === "AZ" ? 4.15 : 2.2;
  if (territory === "russin") return 2.2;
  return standardPrice;
}

/** First moment of ZIP pricing: midnight, 12 Dec 2026, US Eastern. Quotes created before it stay on standard pricing. */
export const ZIP_PRICING_STARTS_AT = "2026-12-12T05:00:00Z";

/** A quote created before ZIP pricing: it was already sent, so it keeps standard pricing and needs no ZIP. */
export function pricedBeforeZips(createdAt: string | null | undefined): boolean {
  if (!createdAt) return false;
  const t = Date.parse(createdAt);
  return Number.isFinite(t) && t < Date.parse(ZIP_PRICING_STARTS_AT);
}

/** Pre-finish texture price per LF in a territory. */
export function preFinishTexturePrice(standardPrice: number, territory: TerritoryId): number {
  return territory === "hardwoods" ? 1.5 : standardPrice;
}

export const SOURCE_LABEL: Record<TerritoryPrice["source"], string> = {
  standard: "Standard list",
  hardwoods_list: "Hardwoods price sheet",
  hardwoods_margin: "Hardwoods margin (not on their sheet)",
  russin_margin: "Russin margins",
  square_back: "Standard list (Square Back, leftover stock)",
};

/** Printed on every retail quote: Maximo doesn't sell directly. */
export const BALLPARK_TERM =
  "Pricing is a ballpark estimate for reference only. Maximo does not sell directly; final pricing is set by your local dealer and may vary.";
