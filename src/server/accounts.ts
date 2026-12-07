import type { SupabaseClient, User } from "@supabase/supabase-js";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { personForEmail, type AccountPerson } from "@/lib/accounts";

/**
 * One account per person (migration 0052). Right after sign-in: if this email belongs to a person whose
 * account is a different one (another of their company emails), the session becomes that account, and the
 * extra account is merged into it and deleted. Returns the user now signed in. Never blocks a sign-in:
 * on any problem the session stays as it was.
 */
export async function continueAsOneAccount(supabase: SupabaseClient, user: User): Promise<User> {
  const admin = getSupabaseAdmin();
  const email = user.email?.trim().toLowerCase();
  if (!admin || !email) return user;
  try {
    // Already linked to a person: nothing to do.
    const linked = await admin.from("people").select("id").eq("user_id", user.id).maybeSingle();
    if (linked.error || linked.data) return user;

    const { data, error } = await admin.from("people").select("id, user_id, active, email, alt_emails");
    if (error) return user;
    const hit = personForEmail(email, (data as AccountPerson[] | null) ?? []);
    if (!hit?.person.user_id || hit.person.user_id === user.id) return user;
    const keep = hit.person.user_id;

    const target = await admin.auth.admin.getUserById(keep);
    const keepEmail = target.data.user?.email;
    if (target.error || !keepEmail) return user;
    const link = await admin.auth.admin.generateLink({ type: "magiclink", email: keepEmail });
    const tokenHash = link.data.properties?.hashed_token;
    if (link.error || !tokenHash) return user;
    const swapped = await supabase.auth.verifyOtp({ type: "magiclink", token_hash: tokenHash });
    if (swapped.error || !swapped.data.user) return user;

    // Signed in as the person's account now: fold the extra one into it (adds this email to theirs).
    const merged = await admin.rpc("merge_accounts", { stray: user.id, keep });
    if (merged.error) console.error("merge_accounts", merged.error.message);
    return swapped.data.user;
  } catch (e) {
    console.error("continueAsOneAccount", e);
    return user;
  }
}
