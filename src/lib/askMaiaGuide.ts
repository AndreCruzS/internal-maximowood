import { DEPARTMENTS, TOOLS, type DepartmentId } from "@/lib/intranet";

/**
 * Ask Maia's guide to the intranet itself: its pages and tools, what each one does and the words people use to ask
 * for it (Portuguese, English, Spanish). Maia searches this with `find_page`, so it can send people straight to the
 * right place ("I need to quote a Maximo customer" → Quote Builder).
 *
 * Keep it in step with the app: when a page or tool is added, add an entry (or add `details`/`keywords` to TOOLS
 * entries below). `details` should only say what the page really does.
 */

export type GuidePage = {
  /** Stable id, e.g. "tool:/calculator". */
  id: string;
  title: string;
  /** In-app path ("/calculator") or an https URL for external tools. */
  href: string;
  department?: DepartmentId;
  company?: string;
  /** What it does, who it's for, how to start. Plain text. */
  details: string;
  /** Extra words people may use, any language. */
  keywords: string;
  /** When the page is open to everyone but only some people can do certain things there. Must match the app. */
  access?: string;
};

/** Richer text for TOOLS entries (by href). Falls back to the tool's own description. */
const TOOL_EXTRA: Record<string, { details?: string; keywords: string; access?: string }> = {
  "/calculator": {
    details:
      "Maximo's quote calculator for sales. Retail quote: end-customer prices for Thermo, Hardwood and Accoya products, with add-ons, waste, piece lengths and promo pricing; items go into a quote cart and you can download a PDF quote. The B2B quote (Distributor / Dealer tiers, live price sheet) and your saved quotes are in the same Quote Builder. From a quote you can send it to the customer or save it to HubSpot.",
    access: "Everyone can make quotes and sees their own saved quotes; only intranet admins see everyone's.",
    keywords: "orçamento orcamento cotação cotacao quote quotation presupuesto cotización cotizacion calculadora calculator preço preco price cliente customer client pdf maximo deck decking thermo accoya hardwood",
  },
  "/tally": { keywords: "tally romaneio pacotes packs comprimentos lengths largos pedido order dividir split" },
  "/checklists": { keywords: "checklist aprovação aprovacao approval cliente client logística logistica logistics pedido aprovado approved quote" },
  "/pricing": {
    details: "The Maximo price list: every product with all price tiers and promo scenarios, read live from the pricing sheet.",
    keywords: "preço preco preços precos price prices pricing lista tabela tier tiers precio precios promo promoção promocion",
  },
  "/inventory": {
    details: "Live Maximo stock by product and branch, with the lengths available per SKU.",
    keywords: "estoque stock inventory inventário inventario disponível disponivel available filial branch sku comprimento length",
  },
  "/expenses": { keywords: "despesas despesa gastos reembolso reimbursement recibo receipt cartão cartao card ramp fundos funds" },
  "/vendors": { access: "Everyone can look up vendors; only Finance and intranet admins add or change them.", keywords: "fornecedor fornecedores vendor vendors proveedor proveedores ofac sanções sancoes sanctions banco bank" },
  "/vendors/request": { keywords: "novo fornecedor new vendor cadastrar registrar register solicitar fornecedor nuevo proveedor" },
  "/travel": { keywords: "viagem viagens travel viaje viajes passagem passagens flight voo hotel carro car reserva booking procurement" },
  "/refer": { keywords: "indicar indicação indicacao referral refer candidato candidate vaga job opening recomendar referido" },
  "/hr": { keywords: "férias ferias folga time off pto vacation vacaciones licença licenca leave pagamento pay salário salario benefícios beneficios benefits rippling holerite payslip" },
  "/holidays": { keywords: "feriado feriados holiday holidays festivo festivos ausências ausencias absences horário horario opening hours escritório office" },
  "/signatures": { keywords: "assinatura assinaturas signature email gmail firma correo" },
  "https://samples.maximowood.com/samples": { keywords: "amostra amostras sample samples muestra muestras" },
};

/** Intranet pages that aren't in TOOLS. */
const PAGES: Omit<GuidePage, "id">[] = [
  { title: "Help & FAQ", href: "/help", details: "Answers to common questions about the intranet and each department, in Portuguese, English and Spanish.", keywords: "ajuda help ayuda faq perguntas questions preguntas dúvida duvida" },
  { title: "People & org chart", href: "/people", details: "Everyone in the group: find a colleague, their department, title and manager, and the org chart.", keywords: "pessoas people personas colega colleague organograma org chart organigrama quem who contato contact equipe team" },
  { title: "Calendar", href: "/calendar", details: "Company calendar with US and Brazil holidays and company events.", keywords: "calendário calendario calendar eventos events" },
  { title: "Knowledge", href: "/knowledge", details: "Knowledge pills, sessions, videos and studies shared by the teams.", keywords: "conhecimento knowledge conocimiento treinamento training capacitación video vídeo sessão session estudo study" },
  { title: "News", href: "/news", details: "Company announcements; some are must-read and ask you to confirm you read them.", keywords: "notícias noticias news comunicados announcements avisos" },
  { title: "Onboarding", href: "/onboarding", details: "Onboarding for new people: the checklist of first steps, and new-hire setup for managers and HR.", keywords: "onboarding integração integracao bienvenida novo funcionário new hire primeiro dia first day contratação" },
  { title: "Handover", href: "/handover", details: "Handover when someone leaves or changes role: what to pass on and to whom (offboarding).", keywords: "handover offboarding desligamento saída saida salida passagem transição transition" },
  { title: "Request a tool", href: "/tool-requests", details: "Ask the intranet team for a new tool that needs intranet data (people, approvals, HubSpot, Ramp…), and follow your request.", access: "You see your own requests and your departments'; intranet admins see all.", keywords: "pedir ferramenta request tool solicitar herramienta nova ferramenta new tool automação automation" },
  { title: "Send feedback / report a problem", href: "/feedback", details: "Tell the intranet team that something on the intranet isn't working, or how it could be better, with screenshots; then follow your report and the team's reply.", access: "You see your own reports; intranet admins see all.", keywords: "feedback sugestão sugestao sugerencia bug erro error problema problem não funciona no funciona not working broken quebrado reportar report melhoria mejora improvement ideia idea idea" },
  { title: "My profile", href: "/profile", details: "Your profile: photo, office, languages, birthday, start date, what people can ask you about; also your assigned to-dos.", keywords: "perfil profile foto photo meus dados my details" },
];

const flagOn = (v: string | undefined) => v === "1";

export function guidePages(): GuidePage[] {
  const tools = TOOLS
    .filter(t => t.href !== "/expenses" || flagOn(process.env.NEXT_PUBLIC_RAMP_ENABLED))
    .map(t => ({
      id: `tool:${t.href}`,
      title: t.name,
      href: t.href,
      department: t.department,
      company: t.company,
      details: TOOL_EXTRA[t.href]?.details ?? t.description,
      access: TOOL_EXTRA[t.href]?.access,
      keywords: `${t.description} ${TOOL_EXTRA[t.href]?.keywords ?? ""}`,
    }));
  const departments = DEPARTMENTS.map(d => ({
    id: `department:${d.id}`,
    title: `${d.name} department`,
    href: `/departments/${d.id}`,
    department: d.id,
    details: `${d.description} The department page has its tools, documents, playbooks (SOPs, policies) and FAQs.`,
    keywords: `${d.name} departamento department ${d.id}`,
  }));
  return [...tools, ...PAGES.map(p => ({ ...p, id: `page:${p.href}` })), ...departments];
}

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const words = (s: string) => norm(s).split(/[^a-z0-9]+/).filter(w => w.length >= 3);

/** Best pages for a query: title words count most, then keywords and details. Accent-insensitive, prefix match. */
export function findPages(query: string, max = 6, pages = guidePages()): GuidePage[] {
  const q = [...new Set(words(query))];
  if (!q.length) return [];
  const scored = pages.map(p => {
    const title = words(p.title), keys = words(`${p.keywords} ${p.company ?? ""}`), body = words(p.details);
    const hit = (list: string[], w: string) => list.some(x => x === w || (w.length >= 4 && (x.startsWith(w) || w.startsWith(x) && x.length >= 4)));
    const score = q.reduce((s, w) => s + (hit(title, w) ? 3 : 0) + (hit(keys, w) ? 2 : 0) + (hit(body, w) ? 1 : 0), 0);
    return { p, score };
  });
  return scored.filter(s => s.score > 0).sort((a, b) => b.score - a.score).slice(0, max).map(s => s.p);
}
