import type { SupabaseClient } from "@supabase/supabase-js";
import { adminEmails } from "@/lib/admin";
import { companyName, departmentById, type CompanyId } from "@/lib/intranet";
import { alreadySent, emailRef, logEmail, renderEmail, sendMail, type MailResult } from "@/server/email";
import {
  TOOL_REQUEST_COLUMNS, buildBrief, localFileName, needLabel,
  type ToolRequest, type ToolRequestFile, type ToolRequestStatus,
} from "@/lib/toolRequests";

export const FILE_COLUMNS = "id, request_id, path, file_name, size, content_type, created_at";

export type LoadedRequest = {
  request: ToolRequest;
  files: ToolRequestFile[];
  requesterName: string | null;
  prototype: { id: string; title: string; url: string; html_path: string | null } | null;
};

/** A request with its files, who asked and the HTML tool it starts from. `db` decides what may be seen (user client = RLS). */
export async function loadToolRequest(db: SupabaseClient, id: string): Promise<LoadedRequest | null> {
  const { data } = await db.from("tool_requests").select(TOOL_REQUEST_COLUMNS).eq("id", id).maybeSingle();
  if (!data) return null;
  const request = data as unknown as ToolRequest;
  const [files, person, proto] = await Promise.all([
    db.from("tool_request_files").select(FILE_COLUMNS).eq("request_id", id).order("created_at"),
    request.requester_person_id ? db.from("people").select("full_name").eq("id", request.requester_person_id).maybeSingle() : Promise.resolve({ data: null }),
    request.prototype_link_id ? db.from("links").select("id, title, url, html_path").eq("id", request.prototype_link_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  return {
    request,
    files: (files.data as ToolRequestFile[] | null) ?? [],
    requesterName: (person.data as { full_name: string } | null)?.full_name ?? null,
    prototype: (proto.data as LoadedRequest["prototype"]) ?? null,
  };
}

export const departmentLabel = (id: string) => departmentById(id)?.name ?? id;

export function briefFor(loaded: LoadedRequest, origin: string) {
  const { request, files, requesterName, prototype } = loaded;
  const taken = new Set<string>();
  return buildBrief({
    request,
    departmentName: departmentLabel(request.department_id),
    companyName: request.company_id ? companyName(request.company_id as CompanyId) : null,
    requesterName,
    files: files.map(f => ({ file_name: f.file_name, local: localFileName(f, taken), size: f.size })),
    prototype: prototype ? { title: prototype.title, local: prototype.html_path ? "prototype.html" : null } : null,
    origin,
  });
}

/** Who hears about new requests: TOOL_REQUESTS_EMAIL (comma-separated), else the intranet admins. */
const builders = () => {
  const list = (process.env.TOOL_REQUESTS_EMAIL ?? "").split(",").map(e => e.trim()).filter(Boolean);
  return list.length ? list : adminEmails();
};

/** Tells the intranet team about a new (or resubmitted) request. Once per submission. */
export async function notifySubmitted(admin: SupabaseClient, loaded: LoadedRequest, actorId: string, origin: string): Promise<MailResult[]> {
  const r = loaded.request;
  const subject = `Tool request: ${r.title} (${departmentLabel(r.department_id)})`;
  const mail = renderEmail({
    title: "New tool request",
    intro: `${loaded.requesterName ?? "Someone"} asked for a tool that needs intranet data. Everything they sent is on the request page, with a build brief ready for Claude Code.`,
    rows: [
      ["Tool", r.title],
      ["Department", departmentLabel(r.department_id)],
      ["Brand", r.company_id ? companyName(r.company_id as CompanyId) : ""],
      ["Problem", r.problem.slice(0, 400)],
      ["Needs", r.data_needs.map(needLabel).join(", ")],
      ["Files", loaded.files.length ? String(loaded.files.length) : ""],
      ["Urgency", r.urgency + (r.due_date ? ` · needed by ${r.due_date}` : "")],
    ],
    link: `${origin}/tool-requests/${r.id}`,
    linkLabel: "Open the request",
  });
  const results: MailResult[] = [];
  for (const to of builders()) {
    const ref = emailRef(r.id, "submitted", r.updated_at, to);
    if (await alreadySent(admin, "tool_request_submitted", ref)) continue;
    const result = await sendMail({ to, subject, ...mail });
    results.push(result);
    await logEmail(admin, { kind: "tool_request_submitted", ref_id: ref, to_email: to, subject, created_by: actorId, ...result });
  }
  return results;
}

const STATUS_INTRO: Partial<Record<ToolRequestStatus, string>> = {
  needs_info: "We need a bit more before we can build your tool. Open the request, add what's missing and send it again.",
  accepted: "Your tool request was accepted. We'll start building it soon.",
  building: "We've started building your tool.",
  live: "Your tool is live on the intranet.",
  declined: "Your tool request was declined.",
};

/** Tells the requester their request moved (once per status). */
export async function notifyStatus(admin: SupabaseClient, r: ToolRequest, actorId: string, origin: string): Promise<MailResult[]> {
  const intro = STATUS_INTRO[r.status];
  if (!intro || r.requested_by === actorId) return [];
  const { data } = await admin.auth.admin.getUserById(r.requested_by);
  const to = data?.user?.email;
  if (!to) return [];
  const ref = emailRef(r.id, r.status, r.updated_at);
  if (await alreadySent(admin, "tool_request_status", ref)) return [];
  const subject = r.status === "live" ? `Your tool is live: ${r.title}` : `Your tool request: ${r.title}`;
  const mail = renderEmail({
    title: subject,
    intro,
    rows: [["Tool", r.title], ["Note", r.admin_note], ["Link", r.status === "live" && r.live_url ? new URL(r.live_url, origin).toString() : ""]],
    link: `${origin}/tool-requests/${r.id}`,
    linkLabel: "Open the request",
  });
  const result = await sendMail({ to, subject, ...mail });
  await logEmail(admin, { kind: "tool_request_status", ref_id: ref, to_email: to, subject, created_by: actorId, ...result });
  return [result];
}
