import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseServer } from "@/lib/supabase/server";
import { isAdminUser } from "@/lib/admin";
import { departmentById } from "@/lib/intranet";
import { canEditDepartment } from "@/server/playbooks";
import { DriveError, driveAccountEmail, driveConfigured, fileAsPdf, folderIdFromUrl, listFolder } from "@/server/googleDrive";
import { draftRow, extractPlaybook, importConfigured, saveDraft } from "@/server/playbookImport";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

async function guard(department: string | null | undefined) {
  const supabase = await getSupabaseServer();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) } as const;
  if (!department || !departmentById(department)) return { error: NextResponse.json({ error: "Bad request" }, { status: 400 }) } as const;
  if (!(await canEditDepartment(supabase, department, isAdminUser(user)))) return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) } as const;
  if (!driveConfigured()) return { error: NextResponse.json({ error: "Google Drive isn't connected yet.", setup: true }, { status: 503 }) } as const;
  return { supabase, user } as const;
}

/**
 * GET ?department=&folder=<Drive folder link> → the folder's files, each marked if it's already been imported
 * into this department. The folder must be shared with the service account (its email comes back on 404).
 */
export async function GET(request: NextRequest) {
  const department = request.nextUrl.searchParams.get("department");
  const g = await guard(department);
  if ("error" in g) return g.error;
  const folderId = folderIdFromUrl(request.nextUrl.searchParams.get("folder") ?? "");
  if (!folderId) return NextResponse.json({ error: "That isn't a Google Drive folder link." }, { status: 400 });
  try {
    const folder = await listFolder(folderId);
    const ids = folder.files.map(f => f.id);
    const { data } = ids.length
      ? await g.supabase.from("playbooks").select("id, source_ref").eq("department_id", department!).eq("source_kind", "drive").in("source_ref", ids)
      : { data: [] };
    const imported = Object.fromEntries(((data ?? []) as { id: string; source_ref: string }[]).map(r => [r.source_ref, r.id]));
    return NextResponse.json({ name: folder.name, files: folder.files.map(f => ({ ...f, playbookId: imported[f.id] ?? null })) });
  } catch (e) {
    if (e instanceof DriveError) {
      return NextResponse.json({ error: "Folder not found. Share it with the intranet's Google account first.", shareWith: driveAccountEmail() }, { status: 404 });
    }
    console.error("[drive list]", e);
    return NextResponse.json({ error: "Couldn't read the folder." }, { status: 502 });
  }
}

/** POST { department, fileId } → imports one file as a draft playbook; returns { id }. One file per call keeps each under the time limit. */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { department?: string; fileId?: string };
  const g = await guard(body.department);
  if ("error" in g) return g.error;
  if (!importConfigured()) return NextResponse.json({ error: "Import isn't set up yet (AI Gateway isn't available here)." }, { status: 503 });
  const department = body.department!;
  if (!body.fileId || !/^[\w-]{10,}$/.test(body.fileId)) return NextResponse.json({ error: "Bad request" }, { status: 400 });

  const { data: existing } = await g.supabase.from("playbooks").select("id").eq("department_id", department).eq("source_kind", "drive").eq("source_ref", body.fileId).maybeSingle();
  if (existing) return NextResponse.json({ id: (existing as { id: string }).id, already: true });

  try {
    const file = await fileAsPdf(body.fileId);
    const draft = await extractPlaybook(file.pdf, file.name);
    const { data: personId } = await g.supabase.rpc("my_person_id");
    const id = await saveDraft(g.supabase, draftRow(draft, {
      department, userId: g.user.id, personId: (personId as string | null) ?? null,
      source: { kind: "drive", ref: body.fileId, name: file.name, url: file.url },
    }));
    return NextResponse.json({ id });
  } catch (e) {
    console.error("[drive import]", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Import failed" }, { status: 502 });
  }
}
