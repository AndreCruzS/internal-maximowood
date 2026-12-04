#!/usr/bin/env node
/**
 * Pulls a tool request into this repo so Claude Code can build it:
 *
 *   npm run tool-request -- <request id or link>
 *   (= node --env-file=.env.local scripts/tool-request.mjs <request id or link>)
 *
 * Writes tool-requests/<id>/ (git-ignored): BRIEF.md, prototype.html (when it starts from an uploaded
 * HTML tool) and files/ (everything the department attached). Then, in Claude Code:
 *
 *   Build the tool described in tool-requests/<id>/BRIEF.md
 *
 * Needs NEXT_PUBLIC_SUPABASE_URL (or SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY. Optional INTRANET_URL (or NEXT_PUBLIC_SITE_URL) for
 * the links in the brief (default https://intranet.gmxgroup.com). Uses Node 23.6+ (loads the TypeScript lib directly).
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { TOOL_REQUEST_BUCKET, TOOL_REQUEST_COLUMNS, buildBrief, localFileName } from "../src/lib/toolRequests.ts";

const arg = process.argv[2] ?? "";
const id = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.exec(arg)?.[0];
if (!id) {
  console.error("Usage: npm run tool-request -- <request id or link>");
  process.exit(1);
}
const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY (run with --env-file=.env.local).");
  process.exit(1);
}
const origin = (process.env.INTRANET_URL ?? process.env.NEXT_PUBLIC_SITE_URL ?? (/^https?:\/\//.test(arg) ? new URL(arg).origin : "https://intranet.gmxgroup.com")).replace(/\/$/, "");
const db = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });

const { data: request, error } = await db.from("tool_requests").select(TOOL_REQUEST_COLUMNS).eq("id", id).maybeSingle();
if (error || !request) {
  console.error(error?.message ?? `No tool request ${id}.`);
  process.exit(1);
}
const [files, dept, company, person, proto] = await Promise.all([
  db.from("tool_request_files").select("id, file_name, path, size").eq("request_id", id).order("created_at"),
  db.from("departments").select("name").eq("id", request.department_id).maybeSingle(),
  request.company_id ? db.from("companies").select("name").eq("id", request.company_id).maybeSingle() : { data: null },
  request.requester_person_id ? db.from("people").select("full_name").eq("id", request.requester_person_id).maybeSingle() : { data: null },
  request.prototype_link_id ? db.from("links").select("title, html_path").eq("id", request.prototype_link_id).maybeSingle() : { data: null },
]);

const dir = join("tool-requests", id);
await mkdir(join(dir, "files"), { recursive: true });

const download = async (bucket, path, to) => {
  const { data, error: e } = await db.storage.from(bucket).download(path);
  if (e || !data) return console.warn(`  ! couldn't download ${path}: ${e?.message ?? "missing"}`), false;
  await writeFile(join(dir, to), Buffer.from(await data.arrayBuffer()));
  console.log(`  ${to}`);
  return true;
};

console.log(`${request.title} → ${dir}/`);
const taken = new Set();
const local = [];
for (const f of files.data ?? []) {
  const to = localFileName(f, taken);
  if (await download(TOOL_REQUEST_BUCKET, f.path, to)) local.push({ file_name: f.file_name, local: to, size: f.size });
}
let prototype = null;
if (proto.data) {
  const got = proto.data.html_path ? await download("department-tools", proto.data.html_path, "prototype.html") : false;
  prototype = { title: proto.data.title, local: got ? "prototype.html" : null };
}

const brief = buildBrief({
  request,
  departmentName: dept.data?.name ?? request.department_id,
  companyName: company.data?.name ?? null,
  requesterName: person.data?.full_name ?? null,
  files: local,
  prototype,
  origin,
});
// Paths in the brief are relative to the request folder; say so for Claude Code.
await writeFile(join(dir, "BRIEF.md"), `${brief}\n> Files above are in \`${dir}/\`.\n`);
console.log("  BRIEF.md");
console.log(`\nNext, in Claude Code:\n  Build the tool described in ${dir}/BRIEF.md`);
if (request.status === "new" || request.status === "accepted")
  console.log(`\nRemember to set the request to "Building" on ${origin}/tool-requests/${id} so the requester knows.`);
