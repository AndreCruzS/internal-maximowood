import { describe, expect, it } from "vitest";
import {
  diffArrivals, estimateLf, excelSerialToIso, loadMatchesStock, matchesSearch, parseArrivalRows, parseSheetDate,
  statusKey, weekStart,
} from "./arrivals";

// The layout of logistics' "Updated Positions" sheet (week 48, 2026), trimmed to a few rows.
const HEADER = ["SPECIE", "TYPE", "PROFILE", "MEASURE (mm)", "NOMINAL SIZE", "M³", "40'", "REFERENCE", "DIRECTED TO:", "", "DESTINY", "ETD", "ETA", "STATUS"];
const SHEET = [
  ["UPDATED POSITIONS - WEEK 48", "", "", "", "", "", "", "", "", "", "", "", "", ""],
  ["", "", "", "", "", 1501.4, 44, "", "", "", "", "", "", ""],
  HEADER,
  ["Scandinavian Pine", "TW", "Vjoint - Nickel Gap", "19 x 140 x 7' à 16'", "1x6", 45.37, 1, 16760, "Hardwoods", "Sale", "Los Angeles", 46252, 46358, "On hold"],
  ["Ipê", "KD", "S4S E4E ", "25 x 140 x 12' à 22'", "5/4x6", 20.751, 1, 16630, "Inventory", "-", "Miami", 46313, 46376, "On the way"],
  ["Ash", "TW", "S4S E4E - End Match", "21 x 140 x 6' à 12'", "1x6 Plus", 13.4, 0.349, 16803, "Inventory", "-", "Miami", 46316, 46367, "On the way"],
  ["NORX", "NX", "Performance Tigerwood", "-", "-", 47.87, 1, 16804, "Inventory", "-", "Miami", 46315, 46367, "On the way"],
  ["Ipê", "KD", "Deck Tiles", "38mm x 24\" x 24\"", "24x24", 21.788, 1, 16740, "Inventory", "-", "Miami", 46375, 46397, "Released for Shipment"],
  ["Ayous", "TW", "Vjoint - Nickel Gap", "19 x 140 x 4' à 18'", "1x6", 40.78, 1, 16829, "Hardwoods", "Sale", "Oakland", "Dezembro", "January", "Awaiting Booking"],
  ["", "", "", "", "", "", "", "", "", "", "", "", "", ""],
];
const TODAY = new Date("2026-12-08T12:00:00Z");

describe("parseArrivalRows", () => {
  const parsed = parseArrivalRows(SHEET, TODAY);

  it("reads the week, skips the totals and blank rows", () => {
    expect(parsed.week).toBe(48);
    expect(parsed.title).toBe("UPDATED POSITIONS - WEEK 48");
    expect(parsed.loads.map(l => l.line)).toEqual([4, 5, 6, 7, 8, 9]);
  });

  it("reads a load", () => {
    expect(parsed.loads[1]).toMatchObject({
      specie: "Ipê", woodType: "KD", profile: "S4S E4E", nominalSize: "5/4x6", m3: 20.751, containers: 1,
      reference: "16630", directedTo: "Inventory", forStock: true, destination: "Miami",
      etd: "2026-10-18", eta: "2026-12-20", etaApprox: false, status: "On the way", statusKey: "on_the_way",
    });
  });

  it("tells stock from loads already sold to a customer", () => {
    expect(parsed.loads.map(l => l.forStock)).toEqual([false, true, true, true, true, false]);
  });

  it("keeps a month-name ETA as an approximate date and the words", () => {
    const l = parsed.loads[5];
    expect(l).toMatchObject({ eta: "2027-01-01", etaText: "January", etaApprox: true, etdText: "Dezembro", statusKey: "awaiting_booking" });
  });

  it("finds columns by header, not position", () => {
    const swapped = SHEET.map(r => [r[12], ...r.slice(0, 12), r[13]]);
    expect(parseArrivalRows(swapped, TODAY).loads[1]).toMatchObject({ specie: "Ipê", eta: "2026-12-20", reference: "16630" });
  });

  it("warns about rows without a readable ETA, and rejects other sheets", () => {
    const rows = [...SHEET.slice(0, 4), ["Garapa", "KD", "S4S E4E", "", "1x6", 25, 1, 1, "Inventory", "-", "Houston", "", "soon", "On the way"]];
    expect(parseArrivalRows(rows, TODAY).warnings).toEqual([expect.stringContaining("couldn't read the ETA \"soon\"")]);
    expect(() => parseArrivalRows([["Name", "Email"], ["a", "b"]], TODAY)).toThrow(/Updated Positions/);
    expect(() => parseArrivalRows(SHEET.slice(0, 3), TODAY)).toThrow(/no loads/);
  });

  it("gives repeated rows of the same reference their own key", () => {
    const rows = [...SHEET.slice(0, 4), SHEET[3]];
    const keys = parseArrivalRows(rows, TODAY).loads.map(l => l.loadKey);
    expect(new Set(keys).size).toBe(2);
  });
});

describe("cells", () => {
  it("dates", () => {
    expect(excelSerialToIso(46367)).toBe("2026-12-11");
    expect(parseSheetDate("12/18/2026", TODAY).iso).toBe("2026-12-18");
    expect(parseSheetDate("Dezembro", TODAY)).toEqual({ iso: "2026-12-01", text: "Dezembro", approx: true });
    expect(parseSheetDate("março", TODAY).iso).toBe("2027-03-01");
    expect(parseSheetDate("-", TODAY).iso).toBeNull();
  });

  it("status", () => {
    expect(statusKey("Released for Shipment")).toBe("released");
    expect(statusKey("On hold")).toBe("on_hold");
    expect(statusKey("Delivered")).toBe("other");
  });

  it("≈ LF from m³ and the board's section", () => {
    expect(estimateLf("19 x 140 x 7' à 16'", 45.37)).toBe(55959);
    expect(estimateLf("-", 47.87)).toBeNull();
    expect(estimateLf("38mm x 24\" x 24\"", 21.7)).toBeNull();
  });

  it("week start is Monday", () => {
    expect(weekStart("2026-12-13")).toBe("2026-12-07"); // Sunday
    expect(weekStart("2026-12-07")).toBe("2026-12-07");
  });
});

describe("diffArrivals", () => {
  it("new loads, moved ETAs, changed status and loads no longer listed", () => {
    const prev = [
      { loadKey: "a", eta: "2026-12-11", status: "On the way" },
      { loadKey: "b", eta: "2026-12-20", status: "Awaiting Booking" },
      { loadKey: "gone", eta: "2026-12-01", status: "On the way" },
    ];
    const cur = [
      { loadKey: "a", eta: "2026-12-18", status: "On the way" },
      { loadKey: "b", eta: "2026-12-20", status: "Released for Shipment" },
      { loadKey: "c", eta: "2027-01-05", status: "On the way" },
    ];
    const { changes, gone } = diffArrivals(cur, prev);
    expect(changes.get("a")).toEqual({ isNew: false, etaWas: "2026-12-11", statusWas: null });
    expect(changes.get("b")).toEqual({ isNew: false, etaWas: null, statusWas: "Awaiting Booking" });
    expect(changes.get("c")).toEqual({ isNew: true, etaWas: null, statusWas: null });
    expect(gone.map(g => g.loadKey)).toEqual(["gone"]);
  });

  it("the first sheet ever has nothing new", () => {
    expect(diffArrivals([{ loadKey: "a", eta: null, status: "" }], null).changes.get("a")?.isNew).toBe(false);
  });
});

describe("loadMatchesStock", () => {
  const card = (specie: string, model: string, size: string, profile = "-") => ({ specie, model, profile, size });
  const load = (specie: string, profile: string, nominalSize: string) => ({ specie, profile, nominalSize });

  it("matches the stock dictionary's names", () => {
    expect(loadMatchesStock(load("Ipê", "S4S E4E", "5/4x6"), card("IPE", "S4S E4E", "5/4x6"))).toBe(true);
    expect(loadMatchesStock(load("Scandinavian Pine", "Vjoint - Nickel Gap", "1x6"), card("Maximo Thermo Scandinavian Pine", "VJoint - Nickel Gap", "1x6"))).toBe(true);
    expect(loadMatchesStock(load("Clear Radiata Pine", "Nickel Gap", "1x6"), card("Maximo Thermo Clear Radiata", "VJoint - Nickel Gap", "1x6"))).toBe(true);
    expect(loadMatchesStock(load("Scandinavian Pine", "Vjoint - Nickel Gap - Burn Block", "1x6"), card("Thermo Pine", "VJoint - Nickel Gap", "1x6"))).toBe(true);
  });

  it("keeps different products apart", () => {
    expect(loadMatchesStock(load("Ipê", "S4S E4E", "1x6"), card("IPE", "S4S E4E", "5/4x6"))).toBe(false);
    expect(loadMatchesStock(load("Ash", "S4S E4E - End Match", "1x6 Plus"), card("Maximo Thermo Ash", "S4S E4E", "1x6"))).toBe(false);
    expect(loadMatchesStock(load("Ash", "S4S E4E - End Match", "5/4x6"), card("Maximo Thermo Ash", "S4S E4E", "5/4x6"))).toBe(false);
    expect(loadMatchesStock(load("Clear Radiata Pine", "Vjoint - Nickel Gap", "1x6"), card("Thermo Pine", "VJoint - Nickel Gap", "1x6"))).toBe(false);
    expect(loadMatchesStock(load("NORX", "Performance Tigerwood", ""), card("NORX", "Performance Tigerwood", ""))).toBe(false);
  });
});

it("matchesSearch needs every word, ignoring accents", () => {
  const l = { specie: "Ipê", profile: "S4S E4E", nominalSize: "5/4x6", measure: "", reference: "16630", destination: "Miami", directedTo: "Inventory" };
  expect(matchesSearch(l, "ipe 5/4x6")).toBe(true);
  expect(matchesSearch(l, "ipe houston")).toBe(false);
  expect(matchesSearch(l, "  ")).toBe(true);
});
