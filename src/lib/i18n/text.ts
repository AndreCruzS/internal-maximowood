import type { Dict } from "./dictionaries";
import type { OFFICES, Tool } from "@/lib/intranet";

/** Department name in the viewer's language; null = Leadership. */
export function deptName(t: Dict, id: string | null | undefined): string {
  if (!id) return t.departments.leadership;
  const d = (t.departments as Record<string, unknown>)[id];
  return d && typeof d === "object" ? (d as { name: string }).name : id;
}

export function deptDescription(t: Dict, id: string): string {
  const d = (t.departments as Record<string, unknown>)[id];
  return d && typeof d === "object" ? (d as { description: string }).description : "";
}

/** A built-in tool's name/description in the viewer's language (falls back to English in code). */
export const toolText = (t: Dict, tool: Tool) => t.tools[tool.href] ?? { name: tool.name, description: tool.description };

/** Month names for a BCP 47 tag ("pt-BR" → "janeiro"…). */
export const monthName = (tag: string, month1to12: number, style: "long" | "short" = "long") =>
  new Date(2000, month1to12 - 1, 1).toLocaleDateString(tag, { month: style });

/** An office's name and place in the viewer's language ("Remoto"; "Curitiba, PR · Brasil"). */
export function officeText(t: Dict, tag: string, office: (typeof OFFICES)[number]): { name: string; place: string } {
  if (office.id === "remote") return { name: t.offices.remote, place: t.offices.remotePlace };
  let country = "";
  try { country = office.country ? new Intl.DisplayNames([tag], { type: "region" }).of(office.country) ?? "" : ""; } catch { /* old browser */ }
  return { name: office.name, place: office.city && country ? `${office.city} · ${country}` : office.place };
}
