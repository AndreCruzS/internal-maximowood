import { NextResponse } from "next/server";
import { SIGNATURE_BRANDS, signaturePublicBase, type SignatureBrand } from "@/server/signatureHub";

export const dynamic = "force-dynamic";

/** Where a brand's banner goes when the current campaign has no link. */
const FALLBACK: Record<SignatureBrand, string> = {
  maximo: "https://maximowood.com",
  gmx: "https://gmxgroup.com",
  lumber: "https://www.lumberplus.com",
};

/**
 * PUBLIC (no sign-in; listed in the middleware): the banner of every e-mail signature links here.
 * Redirects to the brand's current campaign link (campaigns/manifest.json in the signatures bucket),
 * so changing the campaign changes the link in every signature already sent.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ brand: string }> }) {
  const { brand } = await params;
  if (!SIGNATURE_BRANDS.includes(brand as SignatureBrand)) return new NextResponse("Not found", { status: 404 });
  let target = FALLBACK[brand as SignatureBrand];
  const base = signaturePublicBase();
  if (base) {
    try {
      const r = await fetch(`${base}campaigns/manifest.json`, { cache: "no-store", signal: AbortSignal.timeout(3000) });
      const link = r.ok ? (await r.json())?.brands?.[brand]?.link : null;
      if (typeof link === "string" && /^https:\/\/[^\s]+$/i.test(link)) target = link;
    } catch {
      // storage unreachable: the brand's site is better than an error
    }
  }
  const res = NextResponse.redirect(target, 302);
  res.headers.set("Cache-Control", "public, max-age=300");
  return res;
}
