import { isCompanyEmail } from "@/lib/intranet";

/** A directory entry as sign-in sees it. */
export type AccountPerson = { id: string; user_id: string | null; active: boolean; email: string | null; alt_emails: string[] | null };

const emails = (p: AccountPerson) => [p.email, ...(p.alt_emails ?? [])].filter((e): e is string => !!e).map(e => e.trim().toLowerCase());
const handle = (email: string) => email.split("@")[0] ?? "";

/**
 * Whose sign-in is this email? `learned` = matched by the same handle on another company domain
 * (anna.miguel@maximowood.com → anna.miguel@gmxgroup.com), so the email should be saved as one of the
 * person's other emails. Only active people already linked to an account are matched by handle, and only
 * when exactly one is; otherwise null (the welcome questionnaire links them as usual).
 */
export function personForEmail(email: string, people: AccountPerson[]): { person: AccountPerson; learned: boolean } | null {
  const e = email.trim().toLowerCase();
  if (!e.includes("@")) return null;
  const exact = people.filter(p => emails(p).includes(e));
  if (exact.length) return { person: exact.find(p => p.active) ?? exact[0], learned: false };
  if (!isCompanyEmail(e)) return null;
  const h = handle(e);
  if (h.length < 3) return null;
  const same = people.filter(p => p.active && p.user_id && emails(p).some(x => isCompanyEmail(x) && handle(x) === h));
  return same.length === 1 ? { person: same[0], learned: true } : null;
}
