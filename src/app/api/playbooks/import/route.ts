import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseServer } from "@/lib/supabase/server";
import { isAdminUser } from "@/lib/admin";
import { departmentById } from "@/lib/intranet";
import { IMPORT_TYPES, PLAYBOOK_SOURCE_BUCKET, importExt } from "@/lib/playbooks";
import { canEditDepartment } from "@/server/playbooks";
import { draftRow, extractPlaybook, importConfigured, saveDraft } from "@/server/playbookImport";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * File (PDF, .docx, PNG/JPG/WebP) → draft playbook. The browser first uploads it to the private "playbook-sources"
 * bucket (`<department>/<uuid>.<ext>`, so large files don't go through this function), then posts its path here.
 * Body: { department, path, name }. Returns { id } of the new draft.
 */
export async function POST(request: NextRequest) {
  const supabase = await getSupabaseServer();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!importConfigured()) return NextResponse.json({ error: "Import isn't set up yet (AI Gateway isn't available here)." }, { status: 503 });

  const body = (await request.json().catch(() => ({}))) as { department?: string; path?: string; name?: string };
  const { department, path } = body;
  const name = (body.name ?? "").slice(0, 200) || "document";
  const mediaType = path ? IMPORT_TYPES[importExt(path)] : undefined;
  if (!department || !departmentById(department) || !path || !path.startsWith(`${department}/`) || !mediaType) {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
  if (!(await canEditDepartment(supabase, department, isAdminUser(user)))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const file = await supabase.storage.from(PLAYBOOK_SOURCE_BUCKET).download(path);
  if (file.error || !file.data) return NextResponse.json({ error: "Couldn't read the uploaded file." }, { status: 404 });

  try {
    const draft = await extractPlaybook({ bytes: Buffer.from(await file.data.arrayBuffer()), mediaType, name });
    const { data: personId } = await supabase.rpc("my_person_id");
    const id = await saveDraft(supabase, draftRow(draft, {
      department, userId: user.id, personId: (personId as string | null) ?? null,
      source: { kind: "upload", ref: path, name },
    }));
    return NextResponse.json({ id });
  } catch (e) {
    console.error("[playbook import]", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Import failed" }, { status: 502 });
  }
}
