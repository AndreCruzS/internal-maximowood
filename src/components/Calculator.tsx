"use client";

import { useState, useMemo } from "react";
import React from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import {
  getNominalSizes,
  getProfiles,
  findProduct,
  getPrice,
  parseExposedFaceInches,
  lfToSqft,
  sqftToLf,
  COATING_OPTIONS,
  calculateCoatingNeeded,
  PRE_FINISH_COLOR_OPTIONS,
  PRE_FINISH_COLORS,
  PRE_FINISH_TEXTURES,
  PRE_FINISH_TEXTURE_PRICE_PER_LF,
  MILLING_PRICE_PER_LF,
  calculateAddOnCost,
  WASTE_OPTIONS,
  applyWaste,
  getSpeciesByCategory,
  ALL_PRODUCTS,
  productsFromPricing,
  categoryOf,
  withDistPrice,
  PROMO_PRODUCTS,
  type LengthType,
  type CoatingId,
  type PreFinishColorType,
  type WasteId,
  type AddOnConfig,
  type PromoScenario,
  type Product,
} from "@/lib/products";
import {
  SOURCE_LABEL, TERRITORIES, cleanZip, preFinishColorPrice, preFinishTexturePrice, pricedBeforeZips, territoryForZip, territoryPrice,
  type TerritoryId,
} from "@/lib/territories";
import { Calculator as CalculatorIcon, Droplet, RotateCcw, Wrench, FileText, ChevronRight, Plus, Trash2, ShoppingCart, Ruler, MapPin, Ban, Handshake } from "lucide-react";
import QuoteModal, { type QuoteCartItem } from "@/components/QuoteModal";
import { distributePieces, type PieceLengthResult } from "@/lib/pieceLengths";
import { isMetricLength, lengthLabel, realFt } from "@/lib/realLengths";
import SavedQuoteBanner from "@/components/SavedQuoteBanner";
import { useSavedQuote } from "@/hooks/useSavedQuote";
import { usePricing } from "@/lib/api";
import type { QuoteLineItem } from "@/lib/generateQuotePDF";
import ThermoPriceNotice from "@/components/ThermoPriceNotice";

type InputMode = "lf" | "sqft" | "boards";

type Results = {
  rawLF: number;
  rawSqft: number;
  wastedLF: number;
  wastedSqft: number;
  wastePercent: string;
  pricePerLF: number;
  materialCost: number;
  addOnCost: number;
  totalCost: number;
  coatingCans: number | null;
  coatingLabel: string;
  addOnBreakdown: { label: string; amount: number }[];
  // Piece length calculation
  pieceLengthResult: PieceLengthResult | null;
};

// Use QuoteCartItem from QuoteModal (already has all needed fields)
type CartItem = QuoteCartItem;

// ── Design tokens ─────────────────────────────────────────────────────────────
const GOLD = "#009f67"; // GMX Forest Green (accent)
const BLACK = "#1A1A1A";

// ── Step card wrapper ─────────────────────────────────────────────────────────
function StepCard({
  step,
  title,
  icon,
  children,
}: {
  step: number;
  title: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="bg-white rounded-xl border border-[#E5E7EB] shadow-sm overflow-hidden">
      <div className="flex items-center gap-3 px-5 py-3.5 border-b border-[#E5E7EB] bg-[#F9FAFB]">
        <span
          className="w-6 h-6 rounded-full flex items-center justify-center text-xs font-black text-white shrink-0"
          style={{ background: BLACK }}
        >
          {step}
        </span>
        {icon && <span className="text-[#00704a]">{icon}</span>}
        <span className="font-bold text-sm text-[#1A1A1A] uppercase tracking-wide">{title}</span>
      </div>
      <div className="p-5">{children}</div>
    </div>
  );
}

// ── Toggle button ─────────────────────────────────────────────────────────────
function ToggleBtn({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex-1 py-2.5 px-4 rounded-lg text-sm font-semibold border-2 transition-all ${
        active
          ? "text-white border-transparent shadow-md"
          : "bg-white text-[#555] border-[#E5E7EB] hover:border-[#009f67]/50"
      }`}
      style={active ? { background: GOLD, borderColor: GOLD } : {}}
    >
      {children}
    </button>
  );
}

// ── Result metric card ────────────────────────────────────────────────────────
function MetricCard({
  label,
  value,
  unit,
  sub,
  accent,
}: {
  label: string;
  value: string;
  unit: string;
  sub?: string;
  accent?: string;
}) {
  return (
    <div
      className="rounded-xl p-4 border"
      style={{ borderColor: accent ? `${accent}40` : "#E5E7EB", background: accent ? `${accent}10` : "#F9FAFB" }}
    >
      <p className="text-xs font-semibold uppercase tracking-widest mb-1" style={{ color: accent || "#888" }}>
        {label}
      </p>
      {sub && <p className="text-xs mb-1" style={{ color: accent || "#aaa" }}>{sub}</p>}
      <p className="text-4xl font-black leading-none" style={{ color: accent || BLACK }}>
        {value}
      </p>
      <p className="text-xs mt-1 font-medium" style={{ color: accent || "#666" }}>{unit}</p>
    </div>
  );
}

type ProductCategory = "thermo" | "hardwood" | "accoya";

// ── Step 0: the customer's ZIP picks the pricing territory ──────────────────────
function ZipStep({ zip, onChange, area }: {
  zip: string;
  onChange: (zip: string) => void;
  area: ReturnType<typeof territoryForZip>;
}) {
  const t = area ? TERRITORIES[area.territory] : null;
  const unknown = !area && zip.replace(/\D/g, "").length >= 5;
  const tone =
    area?.territory === "blocked" ? "border-red-200 bg-red-50 text-red-800"
    : area?.territory === "russin" ? "border-amber-200 bg-amber-50 text-amber-900"
    : "border-[#009f67]/30 bg-[#009f67]/10 text-[#00704a]";
  const Icon = area?.territory === "blocked" ? Ban : area?.territory === "russin" ? Handshake : MapPin;
  return (
    <StepCard step={0} title="Customer ZIP code" icon={<MapPin className="w-4 h-4" />}>
      <div className="space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor="customer-zip" className="text-xs font-semibold uppercase tracking-wider text-[#888]">ZIP code</Label>
          <Input
            id="customer-zip"
            value={zip}
            onChange={e => onChange(e.target.value)}
            inputMode="numeric"
            autoComplete="postal-code"
            maxLength={10}
            placeholder="e.g. 90210"
            className="h-11 max-w-[12rem] border-[#E5E7EB] focus-visible:ring-[#009f67]"
          />
          <p className="text-xs text-[#888]">Prices follow the local distributor, so enter the ZIP before choosing products.</p>
        </div>
        {unknown && (
          <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">We don&apos;t recognize this ZIP code. Use a 5-digit US ZIP.</p>
        )}
        {area && t && (
          <div className={`flex gap-3 rounded-lg border px-3 py-2.5 text-sm ${tone}`}>
            <Icon className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-bold">{area.state} · {t.name}</p>
              <p className={area.territory === "russin" ? "font-semibold" : ""}>{t.note}</p>
            </div>
          </div>
        )}
      </div>
    </StepCard>
  );
}

export default function Calculator({ quoteId = null }: { quoteId?: string | null }) {
  // Category toggle
  const [category, setCategory] = useState<ProductCategory>("thermo");

  // Step 1 – product selection
  const [selectedSpecies, setSelectedSpecies] = useState("");
  const [selectedSize, setSelectedSize] = useState("");
  const [selectedProfile, setSelectedProfile] = useState("");

  // Step 2 – length type
  const [lengthType, setLengthType] = useState<LengthType>("RL");

  // Step 3 – quantity
  const [quantity, setQuantity] = useState("");
  const [inputMode, setInputMode] = useState<InputMode>("lf");
  // Boards mode: board count × board length → LF
  const [boardCount, setBoardCount] = useState("");
  const [boardLengthFt, setBoardLengthFt] = useState("");

  // Step 4 – waste
  const [wasteId, setWasteId] = useState<WasteId>("none");

  // Step 5 – add-ons
  const [includeMilling, setIncludeMilling] = useState(false);
  const [includePreFinishColor, setIncludePreFinishColor] = useState(false);
  const [preFinishColorType, setPreFinishColorType] = useState<PreFinishColorType>("regular");
  const [includePreFinishTexture, setIncludePreFinishTexture] = useState(false);
  const [preFinishColorName, setPreFinishColorName] = useState("");
  const [preFinishTextureName, setPreFinishTextureName] = useState("");

  // Step 6 – coating
  const [includeCoating, setIncludeCoating] = useState(false);
  const [selectedCoating, setSelectedCoating] = useState<CoatingId>("saicos_2_5L");

  // Step 7 – piece lengths (multi-select)
  const [selectedLengths, setSelectedLengths] = useState<number[]>([]);
  const [customLengthInput, setCustomLengthInput] = useState<string>("");

  const COMMON_LENGTHS = [7, 8, 9, 10, 12, 14, 16];

  const toggleLength = (ft: number) => {
    setSelectedLengths(prev =>
      prev.includes(ft) ? prev.filter(l => l !== ft) : [...prev, ft].sort((a, b) => a - b)
    );
  };

  const addCustomLength = () => {
    const val = parseFloat(customLengthInput);
    if (!isNaN(val) && val > 0 && !selectedLengths.includes(val)) {
      setSelectedLengths(prev => [...prev, val].sort((a, b) => a - b));
    }
    setCustomLengthInput("");
  };

  const [results, setResults] = useState<Results | null>(null);
  const [error, setError] = useState("");
  const [quoteOpen, setQuoteOpen] = useState(false);

  // ── Quote cart ───────────────────────────────────────────────────────────────
  const [cartItems, setCartItems] = useState<CartItem[]>([]);

  // ── Step 0: customer ZIP → pricing territory ─────────────────────────────────
  const [zipInput, setZipInput] = useState("");
  // The territory the lines in the quote were priced for (quotes saved before ZIPs were standard).
  const [cartTerritory, setCartTerritory] = useState<TerritoryId | null>(null);

  // Saved quote being edited (opened from Profile via ?quote=<id>)
  const quote = useSavedQuote(quoteId, q => {
    setCartItems(q.items);
    setZipInput(q.customerZip ?? "");
    setCartTerritory(q.items.length ? (pricedBeforeZips(q.createdAt) ? "standard" : territoryForZip(q.customerZip)?.territory ?? "standard") : null);
  });
  // A quote created before ZIP pricing was already sent: it keeps standard prices and needs no ZIP.
  const legacyPricing = pricedBeforeZips(quote.savedQuote?.createdAt);
  const zipArea = useMemo(() => territoryForZip(zipInput), [zipInput]);
  const area: ReturnType<typeof territoryForZip> = legacyPricing
    ? { zip: zipArea?.zip ?? "", state: zipArea?.state ?? "", territory: "standard" }
    : zipArea;
  const territory: TerritoryId | null = area?.territory ?? null;

  // ── Step 8: Promo Discount state (shown when selected product has a promo entry) ──
  const [promoScenario, setPromoScenario] = useState<PromoScenario>("conservador");
  const [usePromoPrice, setUsePromoPrice] = useState(false);

  // ── Custom price: the rep sets the $/LF for this line instead of the list price ──
  const [useCustomPrice, setUseCustomPrice] = useState(false);
  const [customPriceInput, setCustomPriceInput] = useState("");

  // Live price list from the Google Sheet (source of truth); the built-in list
  // covers the moment before it loads, or a sheet outage.
  const { data: pricingRows } = usePricing();
  const products = useMemo(() => {
    const live = pricingRows ? productsFromPricing(pricingRows) : [];
    return live.length ? live : ALL_PRODUCTS.map(p => withDistPrice({ ...p, category: categoryOf(p) }));
  }, [pricingRows]);

  /** The end-customer price for the customer's territory; null without a ZIP, or where we may not price. */
  const territoryPriceOf = (p: Product | undefined) => (p && territory ? territoryPrice(p, territory) : null);
  const priceIn = (p: Product | undefined, lt: LengthType) => {
    const tp = territoryPriceOf(p);
    return tp ? (lt === "RL" ? tp.rl : tp.fixed) : null;
  };

  // Derived lists
  const speciesList = useMemo(() => getSpeciesByCategory(category, products), [category, products]);
  const sizeList = useMemo(() => getNominalSizes(selectedSpecies, products), [selectedSpecies, products]);
  const profileList = useMemo(() => getProfiles(selectedSpecies, selectedSize, products), [selectedSpecies, selectedSize, products]);
  const selectedProduct = useMemo(
    () => findProduct(selectedSpecies, selectedSize, selectedProfile, products),
    [selectedSpecies, selectedSize, selectedProfile, products]
  );

  // Find a matching promo entry for the currently selected product
  // Promo species use long-form names like "MAXIMO THERMO CLEAR RADIATA"
  // Calculator species use short names like "CLEAR RADIATA"
  // We match by checking if the promo species ends with the selected species (case-insensitive)
  // and profile/size match exactly (case-insensitive)
  const promoMatch = useMemo(() => {
    // Clearance prices come from the standard chain: only for standard-territory quotes.
    if (territory !== "standard") return null;
    if (!selectedSpecies || !selectedProfile || !selectedSize) return null;
    const speciesUpper = selectedSpecies.toUpperCase();
    const profileUpper = selectedProfile.toUpperCase();
    const sizeUpper = selectedSize.toUpperCase();
    return PROMO_PRODUCTS.find(p =>
      p.species.toUpperCase().includes(speciesUpper) &&
      p.profile.toUpperCase() === profileUpper &&
      p.nominalSize.toUpperCase().replace(/\s/g, "") === sizeUpper.replace(/\s/g, "")
    ) ?? null;
  }, [selectedSpecies, selectedProfile, selectedSize, territory]);

  // Reset species/size/profile when category changes
  const handleCategoryChange = (cat: ProductCategory) => {
    setCategory(cat);
    setSelectedSpecies("");
    setSelectedSize("");
    setSelectedProfile("");
    setResults(null);
    setError("");
    resetCustomPrice();
  };
  const currentPrice = priceIn(selectedProduct, lengthType);
  const currentSource = territoryPriceOf(selectedProduct)?.source ?? null;
  const colorPrice = (standard: number) => preFinishColorPrice(standard, territory ?? "standard", area?.state);
  const texturePrice = preFinishTexturePrice(PRE_FINISH_TEXTURE_PRICE_PER_LF, territory ?? "standard");

  /** A new ZIP in another territory reprices everything: the lines already in the quote are cleared (after asking). */
  const handleZipChange = (value: string) => {
    const next = territoryForZip(value)?.territory ?? null;
    if (next && cartItems.length > 0 && cartTerritory && next !== cartTerritory) {
      if (!window.confirm(`This ZIP is in another pricing territory (${TERRITORIES[next].name}). The ${cartItems.length} product(s) already in this quote were priced for ${TERRITORIES[cartTerritory].name} and will be removed. Continue?`)) return;
      setCartItems([]);
      setCartTerritory(null);
    }
    setZipInput(value);
    setResults(null);
    setUsePromoPrice(false);
    resetCustomPrice();
  };

  const openQuote = () => {
    if (!area) { setError("Enter the customer's ZIP code (step 0) before generating the quote."); return; }
    if (area.territory === "blocked") { setError(TERRITORIES.blocked.note); return; }
    setQuoteOpen(true);
  };

  // Reset cascades
  const handleSpeciesChange = (v: string) => { setSelectedSpecies(v); setSelectedSize(""); setSelectedProfile(""); setResults(null); resetCustomPrice(); };
  const handleSizeChange = (v: string) => { setSelectedSize(v); setSelectedProfile(""); setResults(null); resetCustomPrice(); };
  const handleProfileChange = (v: string) => { setSelectedProfile(v); resetCustomPrice(); };

  const handleCalculate = () => {
    setError("");
    if (!area) { setError("Enter the customer's ZIP code first (step 0): prices depend on the territory."); return; }
    if (area.territory === "blocked") { setError(TERRITORIES.blocked.note); return; }
    if (!selectedProduct) { setError("Please select species, size and profile."); return; }
    if (inputMode === "boards") {
      const bc = parseFloat(boardCount);
      const bl = parseFloat(boardLengthFt);
      if (!boardCount || isNaN(bc) || bc <= 0) { setError("Please enter a valid number of boards."); return; }
      if (!boardLengthFt || isNaN(bl) || bl <= 0) { setError("Please enter a valid board length."); return; }
    } else if (!quantity || isNaN(parseFloat(quantity)) || parseFloat(quantity) <= 0) {
      setError("Please enter a valid quantity."); return;
    }
    if (includePreFinishColor && !preFinishColorName) { setError("Please choose the pre-finished color."); return; }
    if (includePreFinishTexture && !preFinishTextureName) { setError("Please choose the pre-finished texture."); return; }

    const exposedIn = parseExposedFaceInches(selectedProduct.exposedFace);
    const pricePerLF = priceIn(selectedProduct, lengthType) ?? 0;

    let rawLF: number, rawSqft: number;
    if (inputMode === "boards") {
      const bc = parseFloat(boardCount);
      const bl = parseFloat(boardLengthFt);
      rawLF = bc * realFt(bl, selectedProduct?.species);
      rawSqft = lfToSqft(rawLF, exposedIn);
    } else if (inputMode === "lf") {
      rawLF = parseFloat(quantity);
      rawSqft = lfToSqft(rawLF, exposedIn);
    } else {
      rawSqft = parseFloat(quantity);
      rawLF = sqftToLf(rawSqft, exposedIn);
    }

    const wastedLF = applyWaste(rawLF, wasteId);
    const wastedSqft = applyWaste(rawSqft, wasteId);
    const wasteOpt = WASTE_OPTIONS.find((w) => w.id === wasteId);
    const wastePercent = wasteOpt && wasteOpt.id !== "none" ? wasteOpt.label : "No waste";

    const materialCost = wastedLF * pricePerLF;

    // Calculate add-on costs
    const preFinishOpt = PRE_FINISH_COLOR_OPTIONS.find((o) => o.id === preFinishColorType);
    const preFinishPrice = colorPrice(preFinishOpt?.pricePerLF ?? 2.20);

    let addOnCost = 0;
    if (includeMilling) addOnCost += wastedLF * MILLING_PRICE_PER_LF;
    if (includePreFinishColor) addOnCost += wastedLF * preFinishPrice;
    if (includePreFinishTexture) addOnCost += wastedLF * texturePrice;

    const addOnBreakdown: { label: string; amount: number }[] = [];
    if (includeMilling) {
      addOnBreakdown.push({ label: `Milling ($${MILLING_PRICE_PER_LF.toFixed(2)}/LF)`, amount: wastedLF * MILLING_PRICE_PER_LF });
    }
    if (includePreFinishColor && preFinishOpt) {
      addOnBreakdown.push({ label: `Pre-Finish Color: ${preFinishColorName} · ${preFinishOpt.label} ($${preFinishPrice.toFixed(2)}/LF)`, amount: wastedLF * preFinishPrice });
    }
    if (includePreFinishTexture) {
      addOnBreakdown.push({ label: `Pre-Finish Texture: ${preFinishTextureName} ($${texturePrice.toFixed(2)}/LF)`, amount: wastedLF * texturePrice });
    }

    const totalCost = materialCost + addOnCost;

    let coatingCans: number | null = null;
    let coatingLabel = "";
    if (includeCoating) {
      coatingCans = calculateCoatingNeeded(wastedSqft, selectedCoating);
      const opt = COATING_OPTIONS.find((c) => c.id === selectedCoating);
      coatingLabel = opt ? opt.label : "";
    }

    // Piece lengths: even mix with the least extra LF (src/lib/pieceLengths.ts)
    const pieceLengthResult: Results["pieceLengthResult"] = distributePieces(wastedLF, selectedLengths, ft => realFt(ft, selectedProduct?.species));

    setResults({
      rawLF: Math.round(rawLF * 100) / 100,
      rawSqft: Math.round(rawSqft * 100) / 100,
      wastedLF: Math.round(wastedLF * 100) / 100,
      wastedSqft: Math.round(wastedSqft * 100) / 100,
      wastePercent,
      pricePerLF,
      materialCost: Math.round(materialCost * 100) / 100,
      addOnCost: Math.round(addOnCost * 100) / 100,
      totalCost: Math.round(totalCost * 100) / 100,
      coatingCans,
      coatingLabel,
      addOnBreakdown,
      pieceLengthResult,
    });
  };

  // ── Price used for the line: custom price > promo price > list price ──────
  const promoPrice = usePromoPrice && promoMatch ? promoMatch[promoScenario].ec : null;
  const priceBeforeCustom = promoPrice ?? results?.pricePerLF ?? 0;
  const customPrice = parseFloat(customPriceInput);
  const customPriceValid = useCustomPrice && customPrice > 0;
  const effectivePricePerLF = customPriceValid ? customPrice : priceBeforeCustom;
  const effectiveMaterialCost = results ? Math.round(effectivePricePerLF * results.wastedLF * 100) / 100 : 0;
  const effectiveTotalCost = results ? Math.round((effectiveMaterialCost + results.addOnCost) * 100) / 100 : 0;
  const lineAddOns = results
    ? [
        ...(promoPrice !== null && !customPriceValid
          ? [{ label: `🏷️ Promo: ${promoScenario.charAt(0).toUpperCase() + promoScenario.slice(1)} scenario (was $${results.pricePerLF.toFixed(2)}/LF)`, amount: 0 }]
          : []),
        ...results.addOnBreakdown,
      ]
    : [];

  const toggleCustomPrice = (on: boolean) => {
    setUseCustomPrice(on);
    if (on && !customPriceInput) setCustomPriceInput(priceBeforeCustom ? priceBeforeCustom.toFixed(2) : "");
  };
  const resetCustomPrice = () => {
    setUseCustomPrice(false);
    setCustomPriceInput("");
  };

  // ── Add current result to cart ───────────────────────────────────────────
  const handleAddToCart = () => {
    if (!results || !selectedProduct) return;
    if (useCustomPrice && !customPriceValid) { setError("Please enter a valid custom price per LF."); return; }
    const speciesLabel = category === "thermo" ? `THERMO® ${selectedSpecies}` : selectedSpecies;
    const newItem: CartItem = {
      species: speciesLabel,
      profile: selectedProfile,
      nominalSize: selectedSize,
      sqft: results.wastedSqft,
      lf: results.wastedLF,
      pricePerLF: effectivePricePerLF,
      total: effectiveMaterialCost,
      addOns: lineAddOns,
      lengthType,
      speciesKey: selectedSpecies,
      profileKey: selectedProfile,
      sizeKey: selectedSize,
      neededLF: results.wastedLF,
      projectLF: results.rawLF,
      projectSqft: results.rawSqft,
      wastePercent: results.wastePercent,
    };
    setCartItems(prev => [...prev, newItem]);
    setCartTerritory(territory);
    // Reset form for next item
    handleResetForm();
  };

  const handleRemoveCartItem = (index: number) => {
    setCartItems(prev => prev.filter((_, i) => i !== index));
  };

  const cartTotal = cartItems.reduce((sum, item) => {
    const addOnTotal = item.addOns ? item.addOns.reduce((a, ao) => a + ao.amount, 0) : 0;
    return sum + item.total + addOnTotal;
  }, 0);

  const handleResetForm = () => {
    setSelectedSpecies("");
    setSelectedSize("");
    setSelectedProfile("");
    setQuantity("");
    setBoardCount("");
    setBoardLengthFt("");
    setWasteId("none");
    setIncludeMilling(false);
    setIncludePreFinishColor(false);
    setPreFinishColorType("regular");
    setIncludePreFinishTexture(false);
    setPreFinishColorName("");
    setPreFinishTextureName("");
    setIncludeCoating(false);
    setSelectedLengths([]);
    setCustomLengthInput("");
    setResults(null);
    setError("");
    setUsePromoPrice(false);
    resetCustomPrice();
  };

  const handleReset = () => {
    handleResetForm();
    setCartItems([]);
    setCartTerritory(null);
    setZipInput("");
    quote.detach();
  };

  // Primary quote item for single-item flow (used when cart is empty)
  const speciesLabel = category === "thermo" ? `THERMO® ${selectedSpecies}` : selectedSpecies;
  const primaryLineItem: QuoteLineItem | null = results && selectedProduct ? {
    species: speciesLabel,
    profile: selectedProfile,
    nominalSize: selectedSize,
    sqft: results.wastedSqft,
    lf: results.wastedLF,
    pricePerLF: effectivePricePerLF,
    total: effectiveMaterialCost,
    addOns: lineAddOns,
    lengthType,
  } : null;

  // All items to pass to the modal (cart items OR current result if cart empty)
  const quoteItems: CartItem[] = cartItems.length > 0
    ? cartItems
    : (primaryLineItem && selectedProduct ? [{
        ...primaryLineItem,
        speciesKey: selectedSpecies,
        profileKey: selectedProfile,
        sizeKey: selectedSize,
        neededLF: results!.wastedLF,
        projectLF: results!.rawLF,
        projectSqft: results!.rawSqft,
        wastePercent: results!.wastePercent,
      }] : []);

  const canOpenQuote = quoteItems.length > 0 && !!area && area.territory !== "blocked";

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

      {/* ── Left: Form ── */}
      <div className="lg:col-span-2 space-y-4">

        {legacyPricing ? (
          <div className="flex gap-3 rounded-xl border border-[#E5E7EB] bg-white px-4 py-3 text-sm text-[#444]">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#009f67]" />
            <p><span className="font-bold">Standard pricing.</span> This quote was created before ZIP code pricing and was already sent, so its prices stay on the standard list. No ZIP code needed.</p>
          </div>
        ) : (
          <ZipStep zip={zipInput} onChange={handleZipChange} area={area} />
        )}

        {/* Category Toggle */}
        <div className="flex gap-2 p-1 rounded-xl" style={{ background: "#F3F4F6", border: "1px solid #E5E7EB" }}>
          <button
            type="button"
            onClick={() => handleCategoryChange("thermo")}
            className="flex-1 py-2.5 rounded-lg text-sm font-bold transition-all"
            style={category === "thermo" ? { background: "#009f67", color: "#fff" } : { background: "transparent", color: "#888" }}
          >
            Thermowood
          </button>
          <button
            type="button"
            onClick={() => handleCategoryChange("hardwood")}
            className="flex-1 py-2.5 rounded-lg text-sm font-bold transition-all"
            style={category === "hardwood" ? { background: "#009f67", color: "#fff" } : { background: "transparent", color: "#888" }}
          >
            Hardwood
          </button>
          <button
            type="button"
            onClick={() => handleCategoryChange("accoya")}
            className="flex-1 py-2.5 rounded-lg text-sm font-bold transition-all"
            style={category === "accoya" ? { background: "#009f67", color: "#fff" } : { background: "transparent", color: "#888" }}
          >
            Accoya
          </button>
        </div>

        {category === "thermo" && <ThermoPriceNotice />}

        {/* Step 1 – Product Selection */}
        <StepCard step={1} title="Select Product">
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold uppercase tracking-wider text-[#888]">Species</Label>
              <Select value={selectedSpecies} onValueChange={handleSpeciesChange}>
                <SelectTrigger className="h-11 border-[#E5E7EB] focus:ring-[#009f67] focus:border-[#009f67]">
                  <SelectValue placeholder="Select species..." />
                </SelectTrigger>
                <SelectContent>
                  {speciesList.map((s) => (
                    <SelectItem key={s} value={s}>
                      {category === "thermo" && (
                        <span className="font-semibold text-[#00704a]">THERMO® </span>
                      )}
                      <span className="text-[#1A1A1A]">{s}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold uppercase tracking-wider text-[#888]">Nominal Size</Label>
              <Select value={selectedSize} onValueChange={handleSizeChange} disabled={!selectedSpecies}>
                <SelectTrigger className="h-11 border-[#E5E7EB] focus:ring-[#009f67] focus:border-[#009f67]">
                  <SelectValue placeholder={selectedSpecies ? "Select size..." : "Select species first"} />
                </SelectTrigger>
                <SelectContent>
                  {sizeList.map((sz) => (
                    <SelectItem key={sz} value={sz}>{sz}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold uppercase tracking-wider text-[#888]">Profile</Label>
              <Select value={selectedProfile} onValueChange={handleProfileChange} disabled={!selectedSize}>
                <SelectTrigger className="h-11 border-[#E5E7EB] focus:ring-[#009f67] focus:border-[#009f67]">
                  <SelectValue placeholder={selectedSize ? "Select profile..." : "Select size first"} />
                </SelectTrigger>
                <SelectContent>
                  {profileList.map((p) => (
                    <SelectItem key={p} value={p}>{p}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {currentPrice !== null && (
              <div
                className="flex items-center justify-between px-4 py-3 rounded-lg"
                style={{ background: `${GOLD}15`, border: `1px solid ${GOLD}30` }}
              >
                <span className="text-sm font-semibold text-[#555]">
                  Base price
                  {currentSource && territory !== "standard" && <span className="block text-xs font-normal text-[#888]">{SOURCE_LABEL[currentSource]}</span>}
                </span>
                <span className="text-lg font-black" style={{ color: GOLD }}>${currentPrice.toFixed(2)}/LF</span>
              </div>
            )}
          </div>
        </StepCard>

        {/* Step 2 – Length Type */}
        <StepCard step={2} title="Length Type">
          <div className="flex gap-2">
            <ToggleBtn active={lengthType === "RL"} onClick={() => setLengthType("RL")}>
              Random Lengths (RL)
            </ToggleBtn>
            <ToggleBtn active={lengthType === "Fixed"} onClick={() => setLengthType("Fixed")}>
              Fixed Lengths
            </ToggleBtn>
          </div>
          {lengthType === "Fixed" && currentPrice !== null && (
            <p className="text-xs mt-2 font-medium" style={{ color: GOLD }}>
              Fixed Length price: ${currentPrice.toFixed(2)}/LF
            </p>
          )}
        </StepCard>

        {/* Step 3 – Piece Lengths (multi-select) */}
        <StepCard step={3} title="Piece Lengths (optional)" icon={<Ruler className="w-4 h-4" />}>
          <p className="text-sm text-[#888] mb-3">
            Select one or more lengths. Pieces are distributed equally across all selected lengths.
            The price does not change — only the piece count.
          </p>
          {isMetricLength(selectedProduct?.species) && (
            <p className="text-xs text-[#888] mb-3 -mt-1">
              Metric-cut lengths: each nominal foot is 0.30 m, so 8&apos; = 94.49&quot; (7.87 LF). Pieces, LF and price use the real length.
            </p>
          )}
          {/* Common length toggles */}
          <div className="flex flex-wrap gap-2 mb-3">
            {COMMON_LENGTHS.map((ft) => (
              <button
                key={ft}
                type="button"
                onClick={() => toggleLength(ft)}
                className={`py-2 px-4 rounded-lg text-sm font-semibold border-2 transition-all ${
                  selectedLengths.includes(ft)
                    ? "text-white shadow-md"
                    : "bg-white text-[#555] border-[#E5E7EB] hover:border-[#009f67]/50"
                }`}
                style={selectedLengths.includes(ft) ? { background: GOLD, borderColor: GOLD } : {}}
              >
                {ft}'
              </button>
            ))}
          </div>
          {/* Custom length input */}
          <div className="flex items-center gap-2 mb-2">
            <Input
              type="number"
              min="1"
              max="40"
              step="1"
              placeholder="Custom length (ft)..."
              value={customLengthInput}
              onChange={(e) => setCustomLengthInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCustomLength(); } }}
              className="h-10 border-[#E5E7EB] focus:ring-[#009f67] focus:border-[#009f67]"
            />
            <button
              type="button"
              onClick={addCustomLength}
              className="h-10 px-4 rounded-lg text-sm font-bold border-2 border-[#E5E7EB] bg-white text-[#555] hover:border-[#009f67]/50 transition-all shrink-0"
            >
              + Add
            </button>
          </div>
          {/* Selected lengths summary */}
          {selectedLengths.length > 0 ? (
            <div
              className="mt-2 p-3 rounded-lg flex flex-wrap gap-2 items-center"
              style={{ background: `${GOLD}12`, border: `1px solid ${GOLD}30` }}
            >
              <span className="text-xs font-bold text-[#888] shrink-0">Selected:</span>
              {selectedLengths.map(l => (
                <span
                  key={l}
                  className="flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold text-white"
                  style={{ background: GOLD }}
                >
                  {l}'
                  <button
                    type="button"
                    onClick={() => toggleLength(l)}
                    className="ml-0.5 text-white/70 hover:text-white"
                  >
                    ×
                  </button>
                </span>
              ))}
              <button
                type="button"
                onClick={() => setSelectedLengths([])}
                className="ml-auto text-xs text-[#888] hover:text-red-500 transition-colors"
              >
                Clear all
              </button>
            </div>
          ) : (
            <p className="text-xs text-[#aaa] mt-1">No lengths selected — piece count will be skipped.</p>
          )}
        </StepCard>

        {/* Step 4 – Quantity */}
        <StepCard step={4} title="Quantity">
          <div className="space-y-3">
            <div className="flex gap-2 flex-wrap">
              <ToggleBtn active={inputMode === "lf"} onClick={() => setInputMode("lf")}>
                Linear Feet (LF)
              </ToggleBtn>
              <ToggleBtn active={inputMode === "sqft"} onClick={() => setInputMode("sqft")}>
                Square Feet (sqft)
              </ToggleBtn>
              <ToggleBtn active={inputMode === "boards"} onClick={() => setInputMode("boards")}>
                🪵 Boards (fence)
              </ToggleBtn>
            </div>

            {inputMode === "boards" ? (
              <div className="space-y-3">
                <p className="text-xs text-[#888]">
                  Enter the number of boards and the length of each board. Total LF = boards × length.
                </p>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold uppercase tracking-wider text-[#888]">Number of Boards</Label>
                    <Input
                      type="number"
                      min="1"
                      step="1"
                      placeholder="Ex: 120 boards"
                      value={boardCount}
                      onChange={(e) => setBoardCount(e.target.value)}
                      className="h-12 text-lg font-semibold border-[#E5E7EB] focus:ring-[#009f67] focus:border-[#009f67]"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold uppercase tracking-wider text-[#888]">Board Length (ft)</Label>
                    <Input
                      type="number"
                      min="1"
                      step="0.5"
                      placeholder="Ex: 8 ft"
                      value={boardLengthFt}
                      onChange={(e) => setBoardLengthFt(e.target.value)}
                      className="h-12 text-lg font-semibold border-[#E5E7EB] focus:ring-[#009f67] focus:border-[#009f67]"
                    />
                  </div>
                </div>
                {boardCount && boardLengthFt && !isNaN(parseFloat(boardCount)) && !isNaN(parseFloat(boardLengthFt)) && (
                  <div
                    className="flex items-center justify-between px-4 py-2.5 rounded-lg"
                    style={{ background: `${GOLD}12`, border: `1px solid ${GOLD}30` }}
                  >
                    <span className="text-sm font-semibold text-[#555]">
                      {parseFloat(boardCount).toFixed(0)} boards × {lengthLabel(parseFloat(boardLengthFt), selectedProduct?.species)}
                    </span>
                    <span className="text-lg font-black" style={{ color: GOLD }}>
                      = {(parseFloat(boardCount) * realFt(parseFloat(boardLengthFt), selectedProduct?.species)).toFixed(2)} LF
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <Input
                type="number"
                min="0"
                step="0.01"
                placeholder={inputMode === "lf" ? "Ex: 500 LF" : "Ex: 250 sqft"}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="h-12 text-lg font-semibold border-[#E5E7EB] focus:ring-[#009f67] focus:border-[#009f67]"
              />
            )}
          </div>
        </StepCard>

        {/* Step 5 – Material Waste */}
        <StepCard step={5} title="Material Waste">
          <p className="text-sm text-[#888] mb-3">Add a waste allowance to the project total.</p>
          <div className="grid grid-cols-4 gap-2">
            {WASTE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setWasteId(opt.id)}
                className={`py-2.5 px-3 rounded-lg text-sm font-semibold border-2 transition-all ${
                  wasteId === opt.id
                    ? "text-white shadow-md"
                    : "bg-white text-[#555] border-[#E5E7EB] hover:border-[#009f67]/50"
                }`}
                style={wasteId === opt.id ? { background: GOLD, borderColor: GOLD } : {}}
              >
                {opt.id === "none" ? "None" : opt.label}
              </button>
            ))}
          </div>
          {wasteId !== "none" && (
            <p className="text-xs mt-2 font-medium" style={{ color: GOLD }}>
              Quantity +{wasteId}% to cover waste.
            </p>
          )}
        </StepCard>

        {/* Step 6 – Add-ons */}
        <StepCard step={6} title="Add-ons" icon={<Wrench className="w-4 h-4" />}>
          <div className="space-y-3">
            {/* Milling */}
            <div className="flex items-center justify-between p-3 rounded-lg border border-[#E5E7EB] bg-[#F9FAFB]">
              <div>
                <p className="font-semibold text-sm text-[#1A1A1A]">Milling</p>
                <p className="text-xs text-[#888]">+${MILLING_PRICE_PER_LF.toFixed(2)}/LF</p>
              </div>
              <Switch
                id="milling-toggle"
                checked={includeMilling}
                onCheckedChange={setIncludeMilling}
                className="data-[state=checked]:bg-[#009f67]"
              />
            </div>

            {/* Pre-Finish: Color */}
            <div
              className="flex items-center justify-between p-3 rounded-lg border bg-[#F9FAFB]"
              style={{ borderColor: includePreFinishColor ? GOLD : "#E5E7EB" }}
            >
              <div>
                <p className="font-semibold text-sm text-[#1A1A1A]">Pre-Finished — Color</p>
                <p className="text-xs text-[#888]">{territory === "hardwoods" || territory === "russin" ? `+$${colorPrice(0).toFixed(2)}/LF, any type` : "Price varies by type"}</p>
              </div>
              <Switch
                id="prefinish-color-toggle"
                checked={includePreFinishColor}
                onCheckedChange={setIncludePreFinishColor}
                className="data-[state=checked]:bg-[#009f67]"
              />
            </div>
            {includePreFinishColor && (
              <div className="pl-3 space-y-1.5">
                <Label className="text-xs font-semibold uppercase tracking-wider text-[#888]">Color</Label>
                <div className="flex gap-2 flex-wrap">
                  {PRE_FINISH_COLORS.map((name) => (
                    <ToggleBtn key={name} active={preFinishColorName === name} onClick={() => setPreFinishColorName(name)}>
                      {name}
                    </ToggleBtn>
                  ))}
                </div>
                <Label className="text-xs font-semibold uppercase tracking-wider text-[#888] block pt-1">Color Type</Label>
                <div className="flex gap-2 flex-wrap">
                  {PRE_FINISH_COLOR_OPTIONS.map((opt) => (
                    <ToggleBtn
                      key={opt.id}
                      active={preFinishColorType === opt.id}
                      onClick={() => setPreFinishColorType(opt.id)}
                    >
                      {opt.label} (${colorPrice(opt.pricePerLF).toFixed(2)}/LF)
                    </ToggleBtn>
                  ))}
                </div>
              </div>
            )}

            {/* Pre-Finish: Texture */}
            <div className="flex items-center justify-between p-3 rounded-lg border border-[#E5E7EB] bg-[#F9FAFB]">
              <div>
                <p className="font-semibold text-sm text-[#1A1A1A]">Pre-Finished — Texture</p>
                <p className="text-xs text-[#888]">+${texturePrice.toFixed(2)}/LF</p>
              </div>
              <Switch
                id="prefinish-texture-toggle"
                checked={includePreFinishTexture}
                onCheckedChange={setIncludePreFinishTexture}
                className="data-[state=checked]:bg-[#009f67]"
              />
            </div>
            {includePreFinishTexture && (
              <div className="pl-3 space-y-1.5">
                <Label className="text-xs font-semibold uppercase tracking-wider text-[#888]">Texture</Label>
                <div className="flex gap-2 flex-wrap">
                  {PRE_FINISH_TEXTURES.map((name) => (
                    <ToggleBtn key={name} active={preFinishTextureName === name} onClick={() => setPreFinishTextureName(name)}>
                      {name}
                    </ToggleBtn>
                  ))}
                </div>
              </div>
            )}
          </div>
        </StepCard>

        {/* Step 7 – Coating */}
        <StepCard step={7} title="Coating SAICOS" icon={<Droplet className="w-4 h-4" />}>
          <div className="space-y-4">
            <div className="flex items-center justify-between p-3 rounded-lg border border-[#E5E7EB] bg-[#F9FAFB]">
              <div>
                <p className="font-semibold text-sm text-[#1A1A1A]">Include coating estimate</p>
                <p className="text-xs text-[#888]">Estimated SAICOS cans needed</p>
              </div>
              <Switch
                id="coating-toggle"
                checked={includeCoating}
                onCheckedChange={setIncludeCoating}
                className="data-[state=checked]:bg-[#009f67]"
              />
            </div>
            {includeCoating && (
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold uppercase tracking-wider text-[#888]">Can Size</Label>
                <Select value={selectedCoating} onValueChange={(v) => setSelectedCoating(v as CoatingId)}>
                  <SelectTrigger className="h-11 border-[#E5E7EB] focus:ring-[#009f67] focus:border-[#009f67]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="saicos_2_5L">SAICOS 2.5L — Coverage: 170 sqft/can</SelectItem>
                    <SelectItem value="saicos_10L">SAICOS 10L — Coverage: 680 sqft/can</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
        </StepCard>

        {/* Action buttons */}
        {error && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700 font-medium">
            {error}
          </div>
        )}
        <div className="flex gap-3">
          <button
            onClick={handleCalculate}
            disabled={!area || area.territory === "blocked" || !selectedProduct || (inputMode === "boards" ? (!boardCount || !boardLengthFt) : !quantity)}
            className="flex-1 h-12 rounded-xl font-black text-sm uppercase tracking-widest text-white transition-all disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2 shadow-md hover:shadow-lg active:scale-[0.98]"
            style={{ background: GOLD }}
          >
            <CalculatorIcon className="w-4 h-4" />
            Calculate
            <ChevronRight className="w-4 h-4" />
          </button>
          <button
            onClick={handleReset}
            className="h-12 px-5 rounded-xl font-semibold text-sm border-2 border-[#E5E7EB] bg-white text-[#555] hover:border-[#009f67]/50 transition-all flex items-center gap-2"
          >
            <RotateCcw className="w-4 h-4" />
            Reset
          </button>
        </div>

        {/* ── Step 8: Promo Discount — only shown when the selected product has a promo entry ── */}
        {promoMatch && (
          <StepCard step={8} title="Promo Discount" icon={<span>🏷️</span>}>
            <div className="space-y-3">
              <p className="text-xs text-[#666]">
                This product is on the clearance list. Select the pricing scenario to apply a promotional End Customer price.
              </p>
              <div className="grid grid-cols-3 gap-2">
                {([
                  { id: "conservador" as PromoScenario, label: "Conservador", sub: "20% margin", color: "#16a34a" },
                  { id: "moderado" as PromoScenario, label: "Moderado", sub: "15% margin", color: "#d97706" },
                  { id: "agressivo" as PromoScenario, label: "Agressivo", sub: "10% margin", color: "#dc2626" },
                ]).map(s => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setPromoScenario(s.id)}
                    className="py-3 px-2 rounded-xl border-2 text-center transition-all"
                    style={promoScenario === s.id
                      ? { borderColor: s.color, background: `${s.color}15` }
                      : { borderColor: "#E5E7EB", background: "white" }
                    }
                  >
                    <p className="text-sm font-black" style={{ color: promoScenario === s.id ? s.color : "#1A1A1A" }}>{s.label}</p>
                    <p className="text-xs font-medium" style={{ color: promoScenario === s.id ? s.color : "#888" }}>{s.sub}</p>
                  </button>
                ))}
              </div>
              <div className="rounded-xl p-4 border-2" style={{ borderColor: "#7C3AED40", background: "#7C3AED08" }}>
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider" style={{ color: "#7C3AED" }}>EC Promo Price</p>
                    <p className="text-xs text-[#888] mt-0.5">
                      {promoMatch.status === "Descontinuado" ? "🔴 Descontinuado" : promoMatch.status === "A confirmar" ? "🟡 A confirmar" : "🟢 Em linha"}
                      {" · "}{promoMatch.nominalSize} · RL only
                    </p>
                  </div>
                  <p className="text-2xl font-black" style={{ color: "#7C3AED" }}>
                    ${promoMatch[promoScenario].ec.toFixed(2)}/LF
                  </p>
                </div>
                <p className="text-xs text-[#888] mt-2">
                  Standard EC price: ${selectedProduct ? getPrice(selectedProduct, "RL").toFixed(2) : "—"}/LF
                  {selectedProduct && promoMatch[promoScenario].ec < getPrice(selectedProduct, "RL") && (
                    <span className="ml-2 font-bold" style={{ color: "#dc2626" }}>
                      −${(getPrice(selectedProduct, "RL") - promoMatch[promoScenario].ec).toFixed(2)} discount
                    </span>
                  )}
                </p>
              </div>
              {/* Apply promo toggle */}
              <div
                className="flex items-center justify-between p-3 rounded-xl border-2 cursor-pointer transition-all"
                style={usePromoPrice
                  ? { borderColor: "#7C3AED", background: "#7C3AED10" }
                  : { borderColor: "#E5E7EB", background: "white" }
                }
                onClick={() => setUsePromoPrice(v => !v)}
              >
                <div>
                  <p className="text-sm font-black" style={{ color: usePromoPrice ? "#7C3AED" : "#1A1A1A" }}>
                    Apply promo price to quote
                  </p>
                  <p className="text-xs" style={{ color: usePromoPrice ? "#7C3AED" : "#888" }}>
                    {usePromoPrice
                      ? `✓ Quote will use $${promoMatch[promoScenario].ec.toFixed(2)}/LF instead of standard price`
                      : "Toggle on to use this promo price when adding to quote"}
                  </p>
                </div>
                <div
                  className="w-10 h-6 rounded-full transition-all flex items-center px-1"
                  style={{ background: usePromoPrice ? "#7C3AED" : "#E5E7EB" }}
                >
                  <div
                    className="w-4 h-4 rounded-full bg-white shadow transition-all"
                    style={{ transform: usePromoPrice ? "translateX(16px)" : "translateX(0)" }}
                  />
                </div>
              </div>
            </div>
          </StepCard>
        )}
      </div>

      {/* ── Right: Results + Cart ── */}
      <div className="lg:col-span-1 space-y-4">

        <SavedQuoteBanner
          savedQuote={quote.savedQuote}
          loading={quote.loading}
          loadError={quote.loadError}
          onStartNew={handleReset}
        />

        {/* ── Quote Cart ── */}
        {cartItems.length > 0 && (
          <div className="bg-white rounded-xl border-2 overflow-hidden" style={{ borderColor: GOLD }}>
            {/* Cart header */}
            <div className="flex items-center justify-between px-4 py-3" style={{ background: BLACK }}>
              <div className="flex items-center gap-2">
                <ShoppingCart className="w-4 h-4" style={{ color: GOLD }} />
                <span className="text-xs font-black uppercase tracking-widest" style={{ color: GOLD }}>
                  Quote — {cartItems.length} {cartItems.length === 1 ? "item" : "items"}
                </span>
              </div>
              <button
                onClick={openQuote}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-black text-white transition-all hover:opacity-90"
                style={{ background: GOLD }}
              >
                <FileText className="w-3.5 h-3.5" />
                {quote.savedQuote ? "Update Quote" : "Generate PDF"}
              </button>
            </div>

            {/* Cart items */}
            <div className="divide-y divide-[#F3F4F6]">
              {cartItems.map((item, idx) => {
                const addOnTotal = item.addOns ? item.addOns.reduce((a, ao) => a + ao.amount, 0) : 0;
                const itemTotal = item.total + addOnTotal;
                return (
                  <div key={idx} className="px-4 py-3 flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-black text-[#1A1A1A] truncate">{item.species}</p>
                      <p className="text-xs text-[#666] truncate">{item.profile} · {item.nominalSize}</p>
                      <p className="text-xs text-[#888]">{item.lf.toLocaleString("en-US", { maximumFractionDigits: 1 })} LF · {item.sqft.toLocaleString("en-US", { maximumFractionDigits: 1 })} sqft</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-sm font-black" style={{ color: GOLD }}>
                        ${itemTotal.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                      <button
                        onClick={() => handleRemoveCartItem(idx)}
                        className="w-6 h-6 rounded-md flex items-center justify-center text-red-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Cart total */}
            <div className="px-4 py-3 flex justify-between items-center" style={{ background: `${GOLD}15`, borderTop: `1px solid ${GOLD}30` }}>
              <span className="text-xs font-black uppercase tracking-wider text-[#555]">Total Quote</span>
              <span className="text-lg font-black" style={{ color: BLACK }}>
                ${cartTotal.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>
          </div>
        )}

        {/* ── Current Calculation Results ── */}
        {results ? (
          <div className="space-y-4 sticky top-24">
            {/* Header */}
            <div className="flex items-center justify-between">
              <p className="text-xs font-black uppercase tracking-widest text-[#888]">Results</p>
              <div className="flex gap-2">
                {/* Add to cart button */}
                <button
                  onClick={handleAddToCart}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border-2 transition-all hover:shadow-md"
                  style={{ borderColor: GOLD, color: BLACK, background: "white" }}
                  title="Add to quote and calculate another product"
                >
                  <Plus className="w-3.5 h-3.5" style={{ color: GOLD }} />
                  Add to Quote
                </button>
                {/* Generate quote (single item or open modal) */}
                <button
                  onClick={openQuote}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-white transition-all hover:shadow-md"
                  style={{ background: GOLD }}
                >
                  <FileText className="w-3.5 h-3.5" />
                  Generate Quote
                </button>
              </div>
            </div>

            {/* Length type badge */}
            <div
              className="text-center py-1.5 px-3 rounded-full text-xs font-bold"
              style={{ background: `${GOLD}20`, color: "#00704a", border: `1px solid ${GOLD}40` }}
            >
              {lengthType === "RL" ? "Random Lengths (RL)" : "Fixed Lengths"} — ${effectivePricePerLF.toFixed(2)}/LF{customPriceValid && customPrice !== priceBeforeCustom ? " (custom)" : ""}
            </div>

            {/* LF */}
            <MetricCard
              label="Linear Feet"
              value={results.wastedLF.toLocaleString()}
              unit={`LF${results.wastePercent !== "No waste" ? " (with waste)" : ""}`}
              sub={results.wastePercent !== "No waste" ? `Base: ${results.rawLF.toLocaleString()} LF + ${results.wastePercent}` : undefined}
              accent={GOLD}
            />

            {/* sqft */}
            <MetricCard
              label="Square Feet"
              value={results.wastedSqft.toLocaleString()}
              unit={`sqft${results.wastePercent !== "No waste" ? " (with waste)" : ""}`}
              sub={results.wastePercent !== "No waste" ? `Base: ${results.rawSqft.toLocaleString()} sqft + ${results.wastePercent}` : undefined}
              accent="#555"
            />

            {/* Piece count result */}
            {results.pieceLengthResult && (
              <div
                className="rounded-xl p-4 border-2"
                style={{ borderColor: "#1A1A1A", background: "#1A1A1A" }}
              >
                <div className="flex items-center gap-2 mb-3">
                  <Ruler className="w-4 h-4" style={{ color: GOLD }} />
                  <p className="text-xs font-black uppercase tracking-widest" style={{ color: GOLD }}>
                    {results.pieceLengthResult.selectedLengths.length === 1
                      ? `Pieces — ${lengthLabel(results.pieceLengthResult.selectedLengths[0], selectedProduct?.species)} each`
                      : `Pieces — ${results.pieceLengthResult.selectedLengths.map(l => lengthLabel(l, selectedProduct?.species)).join(", ")} (even mix)`}
                  </p>
                </div>
                {/* Summary row */}
                <div className="flex items-end gap-4 mb-3">
                  <div>
                    <p className="text-5xl font-black text-white leading-none">{results.pieceLengthResult.totalPieces}</p>
                    <p className="text-xs text-white/50 mt-1">total pieces</p>
                  </div>
                  <div className="pb-1">
                    <p className="text-sm font-black" style={{ color: GOLD }}>
                      = {results.pieceLengthResult.actualLF.toLocaleString()} LF actual
                    </p>
                    <p className="text-xs text-white/40">
                      needed: {results.wastedLF.toLocaleString()} LF → closest fit with these lengths
                    </p>
                  </div>
                </div>
                {/* Per-length breakdown */}
                {results.pieceLengthResult.breakdown.length > 1 && (
                  <div className="space-y-1 border-t border-white/10 pt-3">
                    <p className="text-xs font-bold text-white/40 uppercase tracking-wider mb-2">Breakdown by length</p>
                    {results.pieceLengthResult.breakdown.map(row => (
                      <div key={row.length} className="flex justify-between text-xs">
                        <span className="text-white/60">{row.pieces} pcs × {lengthLabel(row.length, selectedProduct?.species)}</span>
                        <span className="font-bold" style={{ color: GOLD }}>{row.lf} LF</span>
                      </div>
                    ))}
                  </div>
                )}
                {results.pieceLengthResult.actualLF !== results.wastedLF && (
                  <p className="text-xs mt-2 font-medium" style={{ color: "#aaa" }}>
                    +{(results.pieceLengthResult.actualLF - results.wastedLF).toFixed(1)} LF extra vs. needed (whole pieces)
                  </p>
                )}
              </div>
            )}

            {/* Price breakdown */}
            <div className="bg-white rounded-xl border border-[#E5E7EB] overflow-hidden">
              <div className="px-4 py-3 border-b border-[#E5E7EB] bg-[#F9FAFB] flex items-center justify-between gap-2">
                <p className="text-xs font-black uppercase tracking-widest text-[#888]">Price Breakdown</p>
                <label className="flex items-center gap-2 text-xs font-semibold text-[#555] cursor-pointer">
                  Custom price
                  <Switch checked={useCustomPrice} onCheckedChange={toggleCustomPrice} />
                </label>
              </div>
              <div className="p-4 space-y-2">
                {useCustomPrice && (
                  <div className="rounded-lg p-3 mb-1 space-y-1.5" style={{ background: `${GOLD}12`, border: `1px solid ${GOLD}40` }}>
                    <Label htmlFor="custom-price" className="text-xs font-semibold uppercase tracking-wider text-[#888]">Price per LF</Label>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-[#555]">$</span>
                      <Input
                        id="custom-price"
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="0.01"
                        value={customPriceInput}
                        onChange={e => setCustomPriceInput(e.target.value)}
                        className="h-9 bg-white"
                      />
                      <span className="text-sm text-[#555] shrink-0">/LF</span>
                    </div>
                    <p className="text-xs text-[#888]">
                      List price ${priceBeforeCustom.toFixed(2)}/LF. The quote shows only the price you enter.
                    </p>
                  </div>
                )}
                <div className="flex justify-between text-sm">
                  <span className="text-[#666]">Material ({results.wastedLF} LF × ${effectivePricePerLF.toFixed(2)})</span>
                  <span className="font-semibold text-[#1A1A1A]">
                    ${effectiveMaterialCost.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>
                {results.addOnBreakdown.map((item, i) => (
                  <div key={i} className="flex justify-between text-sm">
                    <span className="text-[#666]">{item.label}</span>
                    <span className="font-semibold" style={{ color: GOLD }}>
                      +${item.amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                ))}
                <div
                  className="pt-3 mt-2 flex justify-between items-center rounded-lg px-3 py-2"
                  style={{ background: GOLD }}
                >
                  <span className="font-black text-white text-sm uppercase tracking-wide">Total</span>
                  <span className="font-black text-white text-xl">
                    ${effectiveTotalCost.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>
              </div>
            </div>

            {/* Coating */}
            {results.coatingCans !== null && (
              <div
                className="rounded-xl p-4 border"
                style={{ borderColor: "#009f6740", background: "#009f6710" }}
              >
                <div className="flex items-center gap-2 mb-2">
                  <Droplet className="w-4 h-4" style={{ color: GOLD }} />
                  <p className="text-xs font-black uppercase tracking-widest" style={{ color: GOLD }}>
                    Coating Required
                  </p>
                </div>
                <p className="text-4xl font-black text-[#1A1A1A]">{results.coatingCans}</p>
                <p className="text-xs text-[#666] mt-1">cans of {results.coatingLabel}</p>
                <p className="text-xs text-[#888] mt-0.5">Base: {results.wastedSqft.toLocaleString()} sqft</p>
              </div>
            )}
          </div>
        ) : (
          <div className="sticky top-24 bg-white rounded-xl border border-[#E5E7EB] flex flex-col items-center justify-center py-16 text-center">
            <div
              className="w-16 h-16 rounded-full flex items-center justify-center mb-4"
              style={{ background: `${GOLD}15` }}
            >
              <CalculatorIcon className="w-8 h-8" style={{ color: GOLD }} />
            </div>
            <p className="font-bold text-[#1A1A1A]">No calculation yet</p>
            <p className="text-sm text-[#888] mt-1 max-w-[200px]">
              Fill in the form and click "Calculate"
            </p>
            {cartItems.length === 0 && (
              <p className="text-xs text-[#aaa] mt-2 max-w-[200px]">
                You can add multiple products to the same quote before generating the PDF
              </p>
            )}
          </div>
        )}
      </div>

      {/* Quote Modal */}
      {canOpenQuote && (
        <QuoteModal
          key={quote.savedQuote?.id ?? "new"}
          open={quoteOpen}
          onClose={() => setQuoteOpen(false)}
          items={quoteItems}
          calculator="retail"
          customerZip={area?.zip || cleanZip(zipInput)}
          legacyPricing={legacyPricing}
          savedQuote={quote.savedQuote}
          onSaved={quote.markSaved}
          onItemsChange={setCartItems}
        />
      )}
    </div>
  );
}
