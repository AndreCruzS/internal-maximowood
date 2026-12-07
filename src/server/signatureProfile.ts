import { getSupabaseServer } from "@/lib/supabase/server";
import { canManageSignatures, photoListed, signaturePublicBase } from "@/server/signatureHub";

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

/**
 * How the hub works inside the intranet: the intranet is its back end (public images in the
 * "signatures" bucket, publishing through /api/signatures). isAdmin and photo only show or hide
 * parts of the hub; the API checks them again on every write.
 */
export type SignatureHubConfig = {
  api: string;
  baseUrl: string;
  email: string;
  isAdmin: boolean;
  photo: boolean;
  googleClientId: string | null;
};

export type SignaturePage = { profile: SignatureProfile | null; config: SignatureHubConfig | null };

/** The signed-in person (org chart: people + positions) and the hub set-up for them. */
export async function getSignaturePage(): Promise<SignaturePage> {
  if (isLocalPreview()) return { profile: SAMPLE, config: null };   // no Supabase: the hub runs read-only on its own storage
  const supabase = await getSupabaseServer();
  const baseUrl = signaturePublicBase();
  if (!supabase || !baseUrl) return { profile: null, config: null };
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { profile: null, config: null };
  const [person, manager] = await Promise.all([
    supabase.from("people").select("full_name, phone, company_id, positions(title, sort)").eq("user_id", user.id).maybeSingle(),
    canManageSignatures(supabase, user),
  ]);
  return {
    profile: !person.error && person.data ? toProfile(person.data) : null,
    config: {
      api: "/api/signatures",
      baseUrl,
      email: user.email ?? "",
      isAdmin: manager,
      photo: manager || photoListed(user.email),
      googleClientId: process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || null,
    },
  };
}
