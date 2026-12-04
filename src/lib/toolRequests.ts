/**
 * Tool requests: a department asks the intranet team to build a tool that needs intranet data.
 * No imports on purpose: scripts/tool-request.mjs loads this file straight from Node.
 */

export const TOOL_REQUEST_BUCKET = "tool-requests";
export const MAX_REQUEST_FILE_BYTES = 25 * 1024 * 1024;

export const TOOL_REQUEST_STATUSES = ["new", "needs_info", "accepted", "building", "live", "declined"] as const;
export type ToolRequestStatus = (typeof TOOL_REQUEST_STATUSES)[number];
/** Still waiting on someone (shown under "Open"). */
export const OPEN_STATUSES: ToolRequestStatus[] = ["new", "needs_info", "accepted", "building"];

/** What a tool needs that a stand-alone HTML file can't do. Picking none means it can be uploaded as an HTML tool. */
export const DATA_NEEDS = ["people", "shared_records", "approvals", "emails", "files", "hubspot", "ramp", "rippling", "google", "inventory", "other_system"] as const;
export type DataNeed = (typeof DATA_NEEDS)[number];

export const URGENCIES = ["low", "normal", "high"] as const;
export type Urgency = (typeof URGENCIES)[number];

export type ToolRequest = {
  id: string;
  department_id: string;
  company_id: string | null;
  requested_by: string;
  requester_person_id: string | null;
  title: string;
  problem: string;
  users: string;
  frequency: string;
  steps: string;
  inputs: string;
  outputs: string;
  data_needs: string[];
  approvals: string;
  notifications: string;
  existing_links: string;
  success: string;
  urgency: Urgency;
  due_date: string | null;
  prototype_link_id: string | null;
  status: ToolRequestStatus;
  admin_note: string;
  live_url: string | null;
  created_at: string;
  updated_at: string;
};

export const TOOL_REQUEST_COLUMNS =
  "id, department_id, company_id, requested_by, requester_person_id, title, problem, users, frequency, steps, inputs, outputs, data_needs, approvals, notifications, existing_links, success, urgency, due_date, prototype_link_id, status, admin_note, live_url, created_at, updated_at";

export type ToolRequestFile = { id: string; request_id: string; path: string; file_name: string; size: number; content_type: string; created_at: string };

/** "Q3 report (final).xlsx" → "Q3-report-final.xlsx": safe as a storage key and a local file name. */
export function safeFileName(path: string): string {
  const name = path.split(/[\\/]/).pop() ?? "";
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 10) : "";
  const base = (dot > 0 ? name.slice(0, dot) : name)
    .normalize("NFKD").replace(/\p{M}/gu, "")
    .replace(/[^A-Za-z0-9._-]+/g, "-").replace(/-+/g, "-").replace(/^[-.]+|[-.]+$/g, "")
    .slice(0, 80) || "file";
  return ext ? `${base}.${ext}` : base;
}

/** Where a request's file goes in a local copy (scripts/tool-request.mjs and the brief): files/<safe name>, unique. */
export function localFileName(f: { file_name: string; id: string }, taken: Set<string>): string {
  let name = safeFileName(f.file_name);
  if (taken.has(name)) name = `${f.id.slice(0, 8)}-${name}`;
  taken.add(name);
  return `files/${name}`;
}

/** For the developer: where each need lives in this codebase. */
const NEED_GUIDE: Record<DataNeed, { label: string; where: string }> = {
  people: { label: "Our people / org chart", where: "`people` + `positions` tables (names, managers via `profiles.manager_id`, departments). Read with the user's Supabase client so RLS applies; never expose phone, email or birthday beyond what PeopleView already shows." },
  shared_records: { label: "Records the whole team sees", where: "A new table in a migration with RLS by department (`can_manage(department_id)`, `is_department_editor(department_id)`, `in_department(...)`). See `supabase/migrations/0044_department_editors.sql` for the helpers." },
  approvals: { label: "Approvals / sign-offs", where: "Follow the vendor requests flow: statuses + approvals table + `emailPlan` in `src/server/vendorRequests.ts`; or time off in `0024_time_off_approvals_hr_pay.sql`." },
  emails: { label: "Emails / notifications", where: "`sendMail` + `renderEmail` + `emailRef`/`alreadySent`/`logEmail` in `src/server/email.ts`; add the new kind to `EmailKind` and to `email_log_kind_check` in the migration." },
  files: { label: "File uploads", where: "A private storage bucket created in the migration (see `0036_playbook_imports.sql`), opened through a signed-link route like `src/app/api/vendors/files/[id]/route.ts`." },
  hubspot: { label: "HubSpot", where: "`src/server/hubspot/` (client, fields, execute). Check the private app's scopes before adding calls." },
  ramp: { label: "Ramp", where: "`src/server/ramp/`; gate with `NEXT_PUBLIC_RAMP_ENABLED` like Expenses." },
  rippling: { label: "Rippling", where: "`src/server/rippling/` and the synced tables from `0025_rippling_sync.sql`." },
  google: { label: "Google Drive / Sheets", where: "`src/server/googleDrive.ts` (service account; the folder must be shared with it)." },
  inventory: { label: "Maximo inventory / pricing", where: "`src/server/inventorySync.ts`, `src/server/pricing.ts`, `src/server/products.test.ts`." },
  other_system: { label: "Another system", where: "See the request's answers for which system; ask for API keys through env vars, never in code." },
};

export const needLabel = (n: string) => NEED_GUIDE[n as DataNeed]?.label ?? n;

type BriefInput = {
  request: ToolRequest;
  departmentName: string;
  companyName: string | null;
  requesterName: string | null;
  files: { file_name: string; local: string; size: number }[];
  prototype: { title: string; local: string | null } | null;
  origin: string;
};

const block = (title: string, text: string) => (text.trim() ? `### ${title}\n\n${text.trim()}\n` : "");
const kb = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/**
 * The build brief: everything the department wrote, plus where things live in this codebase, written so
 * it can be handed to Claude Code as-is ("Build the tool in tool-requests/<id>/BRIEF.md").
 */
export function buildBrief({ request: r, departmentName, companyName, requesterName, files, prototype, origin }: BriefInput): string {
  const needs = r.data_needs.filter((n): n is DataNeed => (DATA_NEEDS as readonly string[]).includes(n));
  const lines = [
    `# Tool request: ${r.title}`,
    "",
    `- **Department:** ${departmentName} (\`${r.department_id}\`)${companyName ? ` · brand: ${companyName} (\`${r.company_id}\`)` : ""}`,
    `- **Requested by:** ${requesterName ?? "unknown"} on ${r.created_at.slice(0, 10)}`,
    `- **Urgency:** ${r.urgency}${r.due_date ? ` · needed by ${r.due_date}` : ""}`,
    `- **Request page:** ${origin}/tool-requests/${r.id}`,
    "",
    "## What the department asked for",
    "",
    block("The problem, and how it's done today", r.problem),
    block("Who uses it", [r.users, r.frequency && `How often: ${r.frequency}`].filter(Boolean).join("\n\n")),
    block("How it should work, step by step", r.steps),
    block("What people put in", r.inputs),
    block("What comes out", r.outputs),
    block("Approvals", r.approvals),
    block("Who is told, and when", r.notifications),
    block("What they use today (links)", r.existing_links),
    block("How we'll know it works", r.success),
    "## Data and systems it needs",
    "",
    ...(needs.length ? needs.map(n => `- **${NEED_GUIDE[n].label}:** ${NEED_GUIDE[n].where}`) : ["- None checked. Consider whether this should be an uploaded HTML tool instead."]),
    "",
  ];
  if (prototype || files.length) {
    lines.push("## Files they sent", "");
    if (prototype) lines.push(`- **Prototype (their HTML tool "${prototype.title}")**${prototype.local ? `: \`${prototype.local}\`` : ""}. Treat it as the spec for screens, fields and calculations. Rebuild it in React; don't embed it.`);
    for (const f of files) lines.push(`- \`${f.local}\` (${kb(f.size)})`);
    lines.push("");
  }
  lines.push(
    "## How to build it here",
    "",
    "- Read `AGENTS.md` first: this Next.js version differs from older ones. Check `node_modules/next/dist/docs/` before using an API.",
    `- It's a **${departmentName} department tool**: add a card for it in \`src/lib/intranet.ts\` (\`toolsFor\`) so it shows in the department's Tools section, and its page under \`src/app/(app)/\`. Same pattern as Expenses (commit \`6f4b02c\`).`,
    "- Database changes go in the next numbered migration in `supabase/migrations/`, with RLS on every new table. Reads that use new columns go through `selectCompat` so pages work before the migration runs.",
    "- UI: Tailwind 4 + `src/components/ui/`, `lucide-react` icons, `sonner` toasts, GMX green `#009f67`. No new UI library.",
    "- Every user-facing string goes in `src/lib/i18n/dictionaries.ts` in English, Spanish and Portuguese.",
    "- Add vitest tests for any calculation or status logic (`src/**/*.test.ts`), then run `pnpm check`, `pnpm lint` and `pnpm test`.",
    `- When it's live, set this request to **Live** with the tool's link on ${origin}/tool-requests/${r.id}. The requester gets an email.`,
    "",
  );
  return lines.join("\n").replace(/\n{3,}/g, "\n\n");
}
