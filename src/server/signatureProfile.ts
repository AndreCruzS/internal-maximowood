import { getSupabaseServer } from "@/lib/supabase/server";

/** What the Email Signature hub needs about the signed-in person. */
export type SignatureProfile = {
  name: string;
  position: string;
  phone: string;
  /** Hub theme: the hub has Maximo, GMX and Lumber Plus layouts. */
  brand: "maximo" | "gmx" | "lumber";
  /** True when the person's company has no layout of its own yet (they get GMX's). */
  brandFallback: boolean;
};

const HUB_BRAND: Record<string, SignatureProfile["brand"]> = { maximo: "maximo", gmx: "gmx", lumberplus: "lumber" };

/**
 * Local preview only: `LOCAL_PREVIEW=1` with `next dev` shows a sample person, with no Supabase.
 * Never set in Vercel; `NODE_ENV` is "production" there, so this is ignored anyway.
 */
export const isLocalPreview = () => process.env.NODE_ENV === "development" && process.env.LOCAL_PREVIEW === "1";

const SAMPLE: SignatureProfile = {
  name: "Jane Sample",
  position: "Sales Representative",
  phone: "(305) 555 0100",
  brand: "maximo",
  brandFallback: false,
};

function toProfile(row: { full_name: string | null; phone: string | null; company_id: string | null; positions?: { title: string | null; sort: number | null }[] | null }): SignatureProfile {
  // Someone on two teams has two positions: the first one (lowest sort) is the title.
  const title = [...(row.positions ?? [])].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0))[0]?.title ?? "";
  const brand = HUB_BRAND[row.company_id ?? ""];
  return {
    name: (row.full_name ?? "").trim(),
    position: title.trim(),
    phone: (row.phone ?? "").trim(),
    brand: brand ?? "gmx",
    brandFallback: !brand,
  };
}

/** The signed-in person's details from the org chart (people + positions); null when not found. */
export async function getSignatureProfile(): Promise<SignatureProfile | null> {
  if (isLocalPreview()) return SAMPLE;
  const supabase = await getSupabaseServer();
  if (!supabase) return null;
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data, error } = await supabase
    .from("people")
    .select("full_name, phone, company_id, positions(title, sort)")
    .eq("user_id", user.id)
    .maybeSingle();
  if (error || !data) return null;
  return toProfile(data);
}
