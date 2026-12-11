import type { SupabaseClient } from "@supabase/supabase-js";
import { adminEmails } from "@/lib/admin";
import { alreadySent, emailRef, logEmail, renderEmail, sendMail, type MailResult } from "@/server/email";
import {
  FEEDBACK_COLUMNS, FEEDBACK_FILE_COLUMNS, feedbackRecipients,
  type Feedback, type FeedbackFile, type FeedbackKind, type FeedbackStatus,
} from "@/lib/feedback";

export type LoadedFeedback = { feedback: Feedback; files: FeedbackFile[]; submitterName: string | null };

/** A report with its files and who sent it. `db` decides what may be seen (user client = RLS: only your own). */
export async function loadFeedback(db: SupabaseClient, id: string): Promise<LoadedFeedback | null> {
  const { data } = await db.from("feedback").select(FEEDBACK_COLUMNS).eq("id", id).maybeSingle();
  if (!data) return null;
  const feedback = data as unknown as Feedback;
  const [files, person] = await Promise.all([
    db.from("feedback_files").select(FEEDBACK_FILE_COLUMNS).eq("feedback_id", id).order("created_at"),
    feedback.submitter_person_id ? db.from("people").select("full_name").eq("id", feedback.submitter_person_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  return {
    feedback,
    files: (files.data as FeedbackFile[] | null) ?? [],
    submitterName: (person.data as { full_name: string } | null)?.full_name ?? null,
  };
}

const KIND_LABEL: Record<FeedbackKind, string> = { problem: "Something isn't working", idea: "Idea or improvement", other: "Other" };

/** Tells the intranet team about a new report. Once per report and recipient. */
export async function notifySubmitted(admin: SupabaseClient, loaded: LoadedFeedback, actorId: string, origin: string): Promise<MailResult[]> {
  const f = loaded.feedback;
  const subject = `${f.kind === "problem" ? "Problem" : "Feedback"}: ${f.title}`;
  const mail = renderEmail({
    title: f.kind === "problem" ? "Someone reported a problem" : "New feedback on the intranet",
    intro: `${loaded.submitterName ?? "Someone"} sent feedback about the intranet.`,
    rows: [
      ["Type", KIND_LABEL[f.kind]],
      ["Title", f.title],
      ["Page", f.page ? new URL(f.page, origin).toString() : ""],
      ["Details", f.details.slice(0, 1000)],
      ["Files", loaded.files.length ? String(loaded.files.length) : ""],
      ["Browser", f.kind === "problem" ? f.user_agent : ""],
    ],
    link: `${origin}/feedback/${f.id}`,
    linkLabel: "Open the report",
  });
  const results: MailResult[] = [];
  for (const to of feedbackRecipients(process.env.FEEDBACK_EMAIL, adminEmails())) {
    const ref = emailRef(f.id, "submitted", to);
    if (await alreadySent(admin, "feedback_submitted", ref)) continue;
    const result = await sendMail({ to, subject, ...mail });
    results.push(result);
    await logEmail(admin, { kind: "feedback_submitted", ref_id: ref, to_email: to, subject, created_by: actorId, ...result });
  }
  return results;
}

const STATUS_INTRO: Partial<Record<FeedbackStatus, string>> = {
  in_progress: "Thanks for your feedback. We're working on it.",
  done: "Thanks for your feedback. It's done: take a look.",
  wont_do: "Thanks for your feedback. We looked at it, and we won't change this for now.",
};

/** Tells the person who sent it that their report moved (once per status). */
export async function notifyStatus(admin: SupabaseClient, f: Feedback, actorId: string, origin: string): Promise<MailResult[]> {
  const intro = STATUS_INTRO[f.status];
  if (!intro || f.submitted_by === actorId) return [];
  const { data } = await admin.auth.admin.getUserById(f.submitted_by);
  const to = data?.user?.email;
  if (!to) return [];
  const ref = emailRef(f.id, f.status, f.updated_at);
  if (await alreadySent(admin, "feedback_status", ref)) return [];
  const subject = `Your feedback: ${f.title}`;
  const mail = renderEmail({
    title: subject,
    intro,
    rows: [["Your report", f.title], ["Note from the intranet team", f.admin_note]],
    link: `${origin}/feedback/${f.id}`,
    linkLabel: "Open your report",
  });
  const result = await sendMail({ to, subject, ...mail });
  await logEmail(admin, { kind: "feedback_status", ref_id: ref, to_email: to, subject, created_by: actorId, ...result });
  return [result];
}
