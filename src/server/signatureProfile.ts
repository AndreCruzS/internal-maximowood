import { getSupabaseServer } from "@/lib/supabase/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { canManageSignatures, ensureSignatureStorage, isIntranetAdmin, photoAllowedFor, signaturePublicBase } from "@/server/signatureHub";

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
  /** Manages banners, links and designs (intranet admins and Marketing). */
  isAdmin: boolean;
  /** May put their own photo in the signature (photo rules; Sales by default). */
  photo: boolean;
  /** Changes the photo rules (intranet admins only). */
  canEditPhotoAccess: boolean;
  googleClientId: string | null;
};

/** setupPending: the hub's storage can't be set up (e.g. no service-role key), so the page says so instead of a broken hub. */
export type SignaturePage = { profile: SignatureProfile | null; config: SignatureHubConfig | null; setupPending?: boolean };

/** The signed-in person (org chart: people + positions) and the hub set-up for them. */
export async function getSignaturePage(): Promise<SignaturePage> {
  const supabase = await getSupabaseServer();
  const admin = getSupabaseAdmin();
  const baseUrl = signaturePublicBase();
  if (!supabase || !admin || !baseUrl) return { profile: null, config: null, setupPending: true };
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { profile: null, config: null };
  // the app creates its storage buckets itself; until that works (e.g. no service-role key), say so
  if (!(await ensureSignatureStorage(admin))) return { profile: null, config: null, setupPending: true };
  const [person, manager, intranetAdmin, photo] = await Promise.all([
    supabase.from("people").select("full_name, phone, company_id, positions(title, sort)").eq("user_id", user.id).maybeSingle(),
    canManageSignatures(supabase, user),
    isIntranetAdmin(supabase, user),
    photoAllowedFor(admin, user.id),
  ]);
  return {
    profile: !person.error && person.data ? toProfile(person.data) : null,
    config: {
      api: "/api/signatures",
      baseUrl,
      email: user.email ?? "",
      isAdmin: manager,
      photo,
      canEditPhotoAccess: intranetAdmin,
      googleClientId: process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || null,
    },
  };
}
