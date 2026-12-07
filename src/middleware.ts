import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// /auth/callback finishes Google sign-in (there is no session yet).
// /api/auth sends and checks the emailed sign-in codes (also before there is a session).
// /api/ramp/webhook is called by Ramp and checks its own signature.
// /api/cron carries its own CRON_SECRET guard — Vercel Cron has no session.
// /signature-link is where the banner of every e-mail signature points (people outside the company click it).
const PUBLIC_PREFIXES = ["/login", "/auth/callback", "/api/auth", "/api/cron", "/api/ramp/webhook", "/signature-link"];

export async function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const isPublic = PUBLIC_PREFIXES.some(p => path === p || path.startsWith(`${p}/`));

  // LOCAL PREVIEW ONLY (signatures-local branch): `next dev` with LOCAL_PREVIEW=1 and no Supabase.
  // Inert in production (NODE_ENV is "production"). Remove before handing this work over.
  if (process.env.NODE_ENV === "development" && process.env.LOCAL_PREVIEW === "1") return NextResponse.next();

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  // Fail closed: with Supabase unconfigured, only /login (which explains the
  // problem) and the cron guard are reachable.
  if (!url || !anonKey) {
    if (isPublic) return NextResponse.next();
    if (path.startsWith("/api/")) {
      return NextResponse.json({ error: "Supabase auth is not configured" }, { status: 401 });
    }
    const redirect = request.nextUrl.clone();
    redirect.pathname = "/login";
    redirect.search = "";
    return NextResponse.redirect(redirect);
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
      },
    },
  });

  // Do not run code between createServerClient and auth.getUser() —
  // it refreshes the session cookie.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user && !isPublic) {
    if (path.startsWith("/api/")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const redirect = request.nextUrl.clone();
    redirect.pathname = "/login";
    redirect.search = "";
    return NextResponse.redirect(redirect);
  }

  if (user && path === "/login") {
    const redirect = request.nextUrl.clone();
    redirect.pathname = "/";
    redirect.search = "";
    return NextResponse.redirect(redirect);
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.png|apple-icon.png|manifest.webmanifest|pdf/|logos/|brand/|kudos/).*)"],
};
