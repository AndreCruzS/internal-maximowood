import { describe, expect, it } from "vitest";
import {
  cleanZip, preFinishColorPrice, pricedBeforeZips, preFinishTexturePrice, stateForZip, territoryForZip, territoryPrice, type PricedProduct,
} from "./territories";

const ayousNg: PricedProduct = { species: "AYOUS", nominalSize: "1 x 6", profile: "V JOINT / NICKEL GAP", priceRL: 5.82, priceFixed: 7.76, priceDist: 2.69 };

describe("ZIP codes", () => {
  it("cleans ZIP and ZIP+4", () => {
    expect(cleanZip(" 02134 ")).toBe("02134");
    expect(cleanZip("02134-1234")).toBe("02134");
    expect(cleanZip("021341234")).toBe("02134");
    expect(cleanZip("2134")).toBeNull();
    expect(cleanZip("ABCDE")).toBeNull();
    expect(cleanZip(null)).toBeNull();
  });

  it("finds the state", () => {
    expect(stateForZip("90210")).toBe("CA");
    expect(stateForZip("85001")).toBe("AZ");
    expect(stateForZip("98101")).toBe("WA");
    expect(stateForZip("97201")).toBe("OR");
    expect(stateForZip("96813")).toBe("HI");
    expect(stateForZip("59101")).toBe("MT");
    expect(stateForZip("10001")).toBe("NY");
    expect(stateForZip("02108")).toBe("MA");
    expect(stateForZip("05401")).toBe("VT");
    expect(stateForZip("20001")).toBe("DC");
    expect(stateForZip("73301")).toBe("TX"); // Austin's own prefix, inside Oklahoma's range
    expect(stateForZip("79901")).toBe("TX");
    expect(stateForZip("88510")).toBe("TX");
    expect(stateForZip("48201")).toBe("MI");
    expect(stateForZip("84101")).toBe("UT");
    expect(stateForZip("00901")).toBeNull(); // Puerto Rico: not a territory we price
    expect(stateForZip("00000")).toBeNull();
  });
});

describe("territoryForZip", () => {
  it("sends each state to its distributor", () => {
    expect(territoryForZip("90210")?.territory).toBe("hardwoods");
    expect(territoryForZip("59101")?.territory).toBe("hardwoods");
    expect(territoryForZip("96813")?.territory).toBe("hardwoods");
    for (const zip of ["04101", "03301", "05401", "02108", "02903", "06103", "10001", "14201", "07102", "19103", "15222", "19901", "21201", "20001"])
      expect(territoryForZip(zip)?.territory, zip).toBe("russin");
    expect(territoryForZip("48201")?.territory).toBe("blocked");
    expect(territoryForZip("75201")?.territory).toBe("blocked");
    expect(territoryForZip("84101")?.territory).toBe("standard"); // Salt Lake City (Capital Lumber)
    expect(territoryForZip("33101")?.territory).toBe("standard");
    expect(territoryForZip("83702")?.territory).toBe("standard"); // Idaho isn't Hardwoods
  });

  it("splits Virginia at Charlottesville", () => {
    expect(territoryForZip("22201")).toEqual({ zip: "22201", state: "VA", territory: "russin" }); // Arlington
    expect(territoryForZip("20147")?.territory).toBe("russin"); // Ashburn
    expect(territoryForZip("22903")?.territory).toBe("russin"); // Charlottesville
    expect(territoryForZip("23219")?.territory).toBe("standard"); // Richmond
    expect(territoryForZip("24011")?.territory).toBe("standard"); // Roanoke
  });

  it("returns null for anything that isn't a US ZIP", () => {
    expect(territoryForZip("")).toBeNull();
    expect(territoryForZip("abc")).toBeNull();
    expect(territoryForZip("00901")).toBeNull();
  });
});

describe("territoryPrice", () => {
  it("keeps the standard list outside the distributor territories", () => {
    expect(territoryPrice(ayousNg, "standard")).toEqual({ rl: 5.82, fixed: 7.76, source: "standard" });
  });

  it("blocks pricing in Michigan and Texas", () => {
    expect(territoryPrice(ayousNg, "blocked")).toBeNull();
  });

  it("uses Hardwoods' sheet when the product is on it, whatever the spelling", () => {
    expect(territoryPrice(ayousNg, "hardwoods")).toEqual({ rl: 5.2, fixed: 6.55, source: "hardwoods_list" });
    expect(territoryPrice({ ...ayousNg, species: "CLEAR RADIATA", profile: "NICKEL GAP (OPX)" }, "hardwoods")).toMatchObject({ rl: 5.05, fixed: 6.35 });
    expect(territoryPrice({ ...ayousNg, species: "CLEAR RADIATA", profile: "NICKEL GAP - OPX" }, "hardwoods")).toMatchObject({ rl: 5.05 });
    expect(territoryPrice({ ...ayousNg, species: "ASH", nominalSize: "1 x 6 Plus", profile: "SQUARE S4S E4E - END MATCH" }, "hardwoods")).toMatchObject({ rl: 8.2, fixed: 10.35 });
    expect(territoryPrice({ ...ayousNg, nominalSize: "2 x 6", profile: "SQUARE S4S E4E" }, "hardwoods")).toMatchObject({ rl: 13.55, fixed: 16.85 });
  });

  it("applies Hardwoods' margin to products not on their sheet", () => {
    const accoya: PricedProduct = { species: "ACCOYA NATURAL", nominalSize: "1 x 6", profile: "SQUARE S4S E4E", priceRL: 9.7, priceFixed: 12.93, priceDist: 4.48 };
    // 4.48 × 1.94 = 8.69; fixed = 8.69 × 1.25 = 10.86
    expect(territoryPrice(accoya, "hardwoods")).toEqual({ rl: 8.69, fixed: 10.86, source: "hardwoods_margin" });
  });

  it("uses Russin's biggest margins: ÷0.75 ÷0.70, fixed ÷0.75", () => {
    expect(territoryPrice(ayousNg, "russin")).toEqual({ rl: 5.12, fixed: 6.83, source: "russin_margin" });
  });

  it("keeps Square Back at the standard price everywhere (leftover stock)", () => {
    const scand: PricedProduct = { species: "SCANDINAVIAN", nominalSize: "5/8 x 4", profile: "V JOINT / SQUARE BACK", priceRL: 2.14, priceFixed: 2.86, priceDist: 0.99 };
    expect(territoryPrice(scand, "hardwoods")).toEqual({ rl: 2.14, fixed: 2.86, source: "square_back" });
    expect(territoryPrice(scand, "russin")).toEqual({ rl: 2.14, fixed: 2.86, source: "square_back" });
  });

  it("falls back to the standard list when there's no distributor price", () => {
    expect(territoryPrice({ ...ayousNg, species: "IPE", priceDist: null }, "russin")).toMatchObject({ rl: 5.82, source: "standard" });
    expect(territoryPrice({ ...ayousNg, species: "IPE", priceDist: 0 }, "hardwoods")).toMatchObject({ rl: 5.82, source: "standard" });
  });
});

describe("add-ons", () => {
  it("prices pre-finish by territory", () => {
    expect(preFinishColorPrice(2.4, "standard")).toBe(2.4);
    expect(preFinishColorPrice(2.7, "hardwoods", "AZ")).toBe(4.15);
    expect(preFinishColorPrice(2.7, "hardwoods", "CA")).toBe(2.2);
    expect(preFinishColorPrice(2.4, "hardwoods", "WA")).toBe(2.2);
    expect(preFinishColorPrice(2.4, "hardwoods")).toBe(2.2);
    expect(preFinishColorPrice(2.7, "russin")).toBe(2.2);
    expect(preFinishTexturePrice(0.5, "hardwoods")).toBe(1.5);
    expect(preFinishTexturePrice(0.5, "russin")).toBe(0.5);
  });
});

describe("quotes sent before ZIP pricing", () => {
  it("keeps standard pricing for quotes created up to 11 Dec 2026 (US Eastern)", () => {
    expect(pricedBeforeZips("2026-11-30T15:00:00Z")).toBe(true);
    expect(pricedBeforeZips("2026-12-11T23:59:00-05:00")).toBe(true);
    expect(pricedBeforeZips("2026-12-12T04:59:59Z")).toBe(true);
    expect(pricedBeforeZips("2026-12-12T05:00:00Z")).toBe(false);
    expect(pricedBeforeZips("2026-12-15T12:00:00Z")).toBe(false);
  });
  it("treats a new quote (no date) as priced by ZIP", () => {
    expect(pricedBeforeZips(null)).toBe(false);
    expect(pricedBeforeZips("")).toBe(false);
  });
});
