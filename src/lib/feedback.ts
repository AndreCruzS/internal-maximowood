/** Feedback: anyone tells the intranet team that something is broken, or could be better. */

export const FEEDBACK_BUCKET = "feedback";
export const MAX_FEEDBACK_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_FEEDBACK_FILES = 5;

export const FEEDBACK_KINDS = ["problem", "idea", "other"] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

export const FEEDBACK_STATUSES = ["new", "in_progress", "done", "wont_do"] as const;
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number];
/** Still waiting on the team (shown under "Open"). */
export const OPEN_FEEDBACK: FeedbackStatus[] = ["new", "in_progress"];

export type Feedback = {
  id: string;
  kind: FeedbackKind;
  title: string;
  details: string;
  page: string;
  user_agent: string;
  submitted_by: string;
  submitter_person_id: string | null;
  status: FeedbackStatus;
  admin_note: string;
  created_at: string;
  updated_at: string;
};

export const FEEDBACK_COLUMNS =
  "id, kind, title, details, page, user_agent, submitted_by, submitter_person_id, status, admin_note, created_at, updated_at";

export type FeedbackFile = { id: string; feedback_id: string; path: string; file_name: string; size: number; content_type: string; created_at: string };
export const FEEDBACK_FILE_COLUMNS = "id, feedback_id, path, file_name, size, content_type, created_at";

/**
 * The intranet page a report is about, from ?from= or a pasted link: only a path on this site
 * ("/travel?tab=mine"), never another site. The feedback pages themselves don't count.
 */
export function feedbackPage(raw: string | null | undefined, origin?: string): string {
  let value = (raw ?? "").trim();
  if (!value) return "";
  if (/^https?:\/\//i.test(value)) {
    try {
      const url = new URL(value);
      if (!origin || url.origin !== new URL(origin).origin) return "";
      value = url.pathname + url.search + url.hash;
    } catch {
      return "";
    }
  }
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return "";
  if (value === "/feedback" || value.startsWith("/feedback/") || value.startsWith("/feedback?")) return "";
  return value.slice(0, 500);
}

/** Pictures are shown inline on the report; everything else downloads. SVG never shows inline (it can run scripts). */
export const isPicture = (contentType: string) => /^image\/(png|jpe?g|gif|webp)$/i.test(contentType);

/** Who hears about new reports: FEEDBACK_EMAIL (comma-separated), else the intranet admins. */
export function feedbackRecipients(feedbackEmail: string | undefined, admins: string[]): string[] {
  const list = (feedbackEmail ?? "").split(",").map(e => e.trim()).filter(Boolean);
  return list.length ? list : admins;
}
