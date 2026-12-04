/**
 * Seniority levels for the org chart: people of the same level sit on the same row, so a
 * manager never lines up with a director. Partners are on top of everyone, then the C-levels,
 * directors and so on. Admins can set a level; otherwise it's read from the job title (EN / ES / PT).
 *   1 partner (sócio, president) · 2 C-level · 3 director · 4 manager · 5 coordinator / lead · 6 specialist / analyst · 7 intern
 */
export const ORG_LEVELS = [1, 2, 3, 4, 5, 6, 7] as const;
export type OrgLevel = (typeof ORG_LEVELS)[number];

const RULES: [OrgLevel, RegExp][] = [
  [7, /\b(estagi[aá]ri[oa]|intern|pasante|becari[oa]|trainee|aprendiz)\b/i],
  // A partner who is also a C-level ("CEO & Sócio") is a partner; so is a president.
  [1, /(?<![\p{L}])(s[oó]ci[oa]|partner|co-?founder|founder|fundador[a]?|co-?fundador[a]?|(?<!vice[- ])president[ea]?)(?![\p{L}])/iu],
  [3, /\b(vp|vice[- ]president[ea]?)\b/i],
  [2, /\b(ceo|coo|cco|cfo|cto|cmo|cio|chro|cro|cpo|chief)\b/i],
  [3, /\b(diretor[a]?|director[a]?)\b/i],
  [4, /\b(gestor[a]?|gerente|manager|head|jef[ea])\b/i],
  [5, /\b(coordenador[a]?|coordinador[a]?|coordinator|supervisor[a]?|lead|l[ií]der|leader)\b/i],
];

/** The level a title suggests; 6 (specialist / analyst) when nothing matches. */
export function inferLevel(title: string): OrgLevel {
  for (const [level, re] of RULES) if (re.test(title)) return level;
  return 6;
}

export const levelOf = (p: { title: string; level?: number | null }): OrgLevel =>
  (p.level && ORG_LEVELS.includes(p.level as OrgLevel) ? p.level : inferLevel(p.title)) as OrgLevel;

/** Ids of a position and everything below it (it can't report to any of these). */
export function descendants(id: string, positions: { id: string; reports_to: string | null }[]): Set<string> {
  const out = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const p of positions) if (p.reports_to && out.has(p.reports_to) && !out.has(p.id)) { out.add(p.id); grew = true; }
  }
  return out;
}
