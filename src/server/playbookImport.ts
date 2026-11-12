import Anthropic from "@anthropic-ai/sdk";
import { getVercelOidcToken } from "@vercel/oidc";
import mammoth from "mammoth";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { DOCX_TYPE, SECTION_KEYS, TEMPLATE_SPEC, type PlaybookTemplate } from "@/lib/playbooks";

/**
 * Turn a document (PDF, Word .docx, or an image such as a PNG screenshot) into a draft playbook: Claude reads it and fills in the intranet's template
 * (type, purpose, scope, roles, numbered steps, definitions…), keeping the original wording. Used by the
 * PDF upload and the Google Drive folder import.
 *
 * Calls Claude through Vercel AI Gateway (billed to the Vercel team; on Vercel it signs in with the
 * deployment's OIDC token, so no key is needed; locally set AI_GATEWAY_API_KEY or run `vercel env pull`).
 * If ANTHROPIC_API_KEY is set, it calls the Claude API directly instead.
 */

const direct = () => Boolean(process.env.ANTHROPIC_API_KEY);
export const importConfigured = () => direct() || Boolean(process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN || process.env.VERCEL);

async function claude(): Promise<{ client: Anthropic; model: string }> {
  if (direct()) return { client: new Anthropic(), model: "claude-opus-5-5" };
  const apiKey = process.env.AI_GATEWAY_API_KEY || (await getVercelOidcToken());
  return { client: new Anthropic({ apiKey, baseURL: "https://ai-gateway.vercel.sh" }), model: "anthropic/claude-opus-5.5" };
}

const Draft = z.object({
  template: z.enum(["sop_detailed", "sop_simple", "policy"]).describe(
    "sop_detailed: a procedure with roles, scope, controls etc. sop_simple: a short how-to with a few steps. policy: rules people must follow and confirm they read.",
  ),
  title: z.string().describe("The document's title, cleaned up (no file extensions, codes or version numbers unless they matter)."),
  summary: z.string().describe("One sentence saying what this is for, shown in lists."),
  category: z.string().describe("A short folder name within the department, e.g. 'Orders', 'Returns', 'Onboarding'. Empty if unclear."),
  language: z.enum(["en", "es", "pt"]).describe("The document's language."),
  purpose: z.string().describe("Purpose / introduction / policy text, as written in the document (plain text, paragraphs separated by blank lines)."),
  scope: z.string().describe("Who and what this applies to. Empty if the document doesn't say."),
  prerequisites: z.string().describe("What's needed before starting (access, documents, tools). Empty if none."),
  escalation: z.string().describe("Who to contact when something goes wrong, exceptions. Empty if none."),
  controls: z.string().describe("Checks, approvals, audit or compliance points. Empty if none."),
  completion: z.string().describe("How you know it's done / expected outcome. Empty if none."),
  steps: z.array(z.object({
    title: z.string().describe("Short imperative step title."),
    body: z.string().describe("The step's details, as written. Use '- ' lines for sub-items."),
  })).describe("The procedure, in order. For a policy, its main rules or sections."),
  roles: z.array(z.object({
    role: z.string().describe("Role or team, with the person's name in brackets if the document names one."),
    responsibility: z.string(),
  })),
  definitions: z.array(z.object({ term: z.string(), definition: z.string() })),
  links: z.array(z.object({ label: z.string(), url: z.string() })).describe("Links (http/https) the document points to."),
  ack_required: z.boolean().describe("True when people should confirm they've read it (policies, compliance rules)."),
});
export type PlaybookDraft = z.infer<typeof Draft>;

const SYSTEM = `You convert company documents (SOPs, policies, guides) into the GMX Group intranet's playbook template.

Keep the document's own wording and language; don't translate, summarise away details, or invent content. Fix only obvious formatting noise (page headers and footers, page numbers, broken line wraps, table-of-contents lines). Put each part of the document where it fits in the template; leave a field empty (or a list empty) when the document has nothing for it. Numbered or sequential instructions become steps; keep their order. Text that fits no field goes in the purpose. Word files arrive as HTML: read its structure, but write plain text. For a screenshot or photo, transcribe the procedure it shows.`;

export type ImportFile = { bytes: Buffer; mediaType: string; name: string };

/** The file as a Claude content block: PDFs and images as they are, Word files as HTML text (headings, lists and tables kept). */
async function fileBlock(f: ImportFile): Promise<Anthropic.ContentBlockParam> {
  if (f.mediaType === "application/pdf") {
    return { type: "document", source: { type: "base64", media_type: "application/pdf", data: f.bytes.toString("base64") }, title: f.name };
  }
  if (f.mediaType === "image/png" || f.mediaType === "image/jpeg" || f.mediaType === "image/webp" || f.mediaType === "image/gif") {
    return { type: "image", source: { type: "base64", media_type: f.mediaType, data: f.bytes.toString("base64") } };
  }
  if (f.mediaType === DOCX_TYPE) {
    const { value } = await mammoth.convertToHtml({ buffer: f.bytes }, {
      convertImage: mammoth.images.imgElement(async () => ({ src: "", alt: "[image]" })),
    });
    if (!value.replace(/<[^>]+>/g, "").trim()) throw new Error("The Word file has no text.");
    return { type: "document", source: { type: "text", media_type: "text/plain", data: value }, title: f.name };
  }
  throw new Error("Only PDF, Word (.docx) and image files can be imported.");
}

export async function extractPlaybook(file: ImportFile): Promise<PlaybookDraft> {
  const { client, model } = await claude();
  const stream = client.messages.stream({
    model,
    max_tokens: 64000,
    output_config: { format: zodOutputFormat(Draft) },
    system: SYSTEM,
    messages: [{
      role: "user",
      content: [
        await fileBlock(file),
        { type: "text", text: `Convert "${file.name}" into a playbook.` },
      ],
    }],
  });
  const message = await stream.finalMessage();
  if (message.stop_reason === "refusal") throw new Error("The document couldn't be processed.");
  if (message.stop_reason === "max_tokens") throw new Error("The document is too long to import in one go.");
  if (!message.parsed_output) throw new Error("Couldn't read the document's structure.");
  return message.parsed_output;
}

const isUrl = (u: string) => /^https?:\/\//i.test(u);

/** The playbooks row for a draft (status "draft"; the team reviews and publishes it in the editor). */
export function draftRow(d: PlaybookDraft, ctx: {
  department: string; userId: string; personId: string | null;
  source: { kind: "upload" | "drive"; ref: string; name: string; url?: string | null };
}) {
  const template: PlaybookTemplate = d.template;
  const sections = { scope: d.scope, prerequisites: d.prerequisites, escalation: d.escalation, controls: d.controls, completion: d.completion };
  const resources = d.links.filter(l => isUrl(l.url)).map(l => ({ label: l.label.trim(), url: l.url.trim() }));
  if (ctx.source.url) resources.unshift({ label: `Original: ${ctx.source.name}`, url: ctx.source.url });
  return {
    department_id: ctx.department,
    kind: TEMPLATE_SPEC[template].kind,
    template,
    title: d.title.trim() || ctx.source.name.replace(/\.[a-z0-9]+$/i, ""),
    summary: d.summary.trim(),
    category: d.category.trim(),
    body: d.purpose.trim(),
    steps: d.steps.map(s => ({ title: s.title.trim(), body: s.body.trim() })).filter(s => s.title || s.body),
    sections: Object.fromEntries(SECTION_KEYS.map(k => [k, sections[k].trim()]).filter(([, v]) => v)),
    roles: d.roles.map(r => ({ role: r.role.trim(), people: [] as string[], responsibility: r.responsibility.trim() })).filter(r => r.role || r.responsibility),
    definitions: d.definitions.map(x => ({ term: x.term.trim(), definition: x.definition.trim() })).filter(x => x.term || x.definition),
    resources,
    ack_required: d.ack_required,
    language: d.language,
    status: "draft" as const,
    owner_person_id: ctx.personId,
    created_by: ctx.userId,
    updated_by: ctx.userId,
    source_kind: ctx.source.kind,
    source_ref: ctx.source.ref,
    source_name: ctx.source.name,
    source_url: ctx.source.url ?? null,
  };
}

/** Insert the draft with the caller's session (RLS: the department's team or an admin). Returns the new id. */
export async function saveDraft(supabase: SupabaseClient, row: ReturnType<typeof draftRow>): Promise<string> {
  const { data, error } = await supabase.from("playbooks").insert(row).select("id").single();
  if (error) throw new Error(error.message);
  return (data as { id: string }).id;
}
