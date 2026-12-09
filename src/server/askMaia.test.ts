import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AskMaiaEvent } from "@/lib/askMaia";
import { askMaia } from "./askMaia";

// ── fakes: no API calls, no database ───────────────────────────────────────────────────────────────
type Res = { stop_reason: string; content: unknown[] };
function fakeClaude(script: Res[], direct = false) {
  const calls: Record<string, unknown>[] = [];
  let i = 0;
  const client = { beta: { messages: { create: async (p: Record<string, unknown>) => { calls.push(structuredClone(p)); return script[Math.min(i++, script.length - 1)]; } } } };
  return { calls, claude: async () => ({ client: client as never, model: "test-model", direct }) };
}
const final = (o: unknown): Res => ({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(o) }] });
const tool = (name: string, input: unknown, id = `tu_${name}`): Res => ({ stop_reason: "tool_use", content: [{ type: "tool_use", id, name, input }] });

const ROWS = [
  { kind: "playbook", id: "p1", title: "Time off policy", snippet: "Request time off in Rippling…", language: "en", url: null },
  { kind: "link", id: "l1", title: "HR handbook", snippet: "", language: null, url: "https://drive.google.com/handbook" },
];
function fakeSupabase({ rows = ROWS, restricted = [] as unknown[], rpcError = null as null | { message: string } } = {}) {
  const rpcCalls: unknown[] = [];
  const supabase = {
    rpc: async (fn: string, args: unknown) => {
      rpcCalls.push({ fn, args });
      if (rpcError) return { data: null, error: rpcError };
      return { data: fn === "ask_maia_restricted_tools" ? restricted : rows, error: null };
    },
    from: () => {
      const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: { title: "Time off policy", body: "Full text: 20 days." }, error: null }) };
      return q;
    },
  };
  return { rpcCalls, supabase: supabase as unknown as SupabaseClient };
}
async function collect(gen: AsyncGenerator<AskMaiaEvent>) {
  const out: AskMaiaEvent[] = [];
  for await (const e of gen) out.push(e);
  return out;
}
const base = { question: "How do I request time off?", history: [], locale: "pt" as const, hrTeam: "br" as const };

describe("askMaia", () => {
  it("searches, reads, answers with sources built on the server", async () => {
    const { claude, calls } = fakeClaude([
      tool("search_intranet", { query: "férias time off" }),
      tool("read_item", { ref: "S1" }),
      final({ answered: true, answer: "Peça pelo Rippling.", sources: ["S1", "S2", "S99"] }),
    ]);
    const { supabase, rpcCalls } = fakeSupabase();
    const events = await collect(askMaia({ ...base, supabase, claude }));
    expect(events[0]).toEqual({ type: "searching", query: "férias time off" });
    expect(events.at(-1)).toEqual({
      type: "answer", text: "Peça pelo Rippling.", answered: true,
      sources: [
        { ref: "S1", kind: "playbook", title: "Time off policy", href: "/playbooks/p1" },
        { ref: "S2", kind: "link", title: "HR handbook", href: "https://drive.google.com/handbook" },
      ], // S99 was never retrieved: dropped
    });
    expect(rpcCalls).toEqual([{ fn: "ask_maia_search", args: { q: "férias time off", max_results: 8 } }]);
    // the context names the answer language and HR team; it's not in the cached system prompt
    const firstUser = (calls[0].messages as { content: string }[])[0].content;
    expect(firstUser).toMatch(/Answer language: Brazilian Portuguese/);
    expect(firstUser).toMatch(/HR team for this person: HR Brasil/);
    expect(calls[0]).not.toHaveProperty("fallbacks"); // gateway: no API-only params
  });

  it("an answer without real sources counts as not answered", async () => {
    const { claude } = fakeClaude([final({ answered: true, answer: "Probably 30 days.", sources: [] })]);
    const events = await collect(askMaia({ ...base, ...fakeSupabase(), claude }));
    expect(events.at(-1)).toMatchObject({ type: "answer", answered: false, sources: [] });
  });

  it("tool errors go back to Claude, not to the person", async () => {
    const { claude, calls } = fakeClaude([
      tool("search_intranet", { query: "x" }),
      final({ answered: false, answer: "Não encontrei. Fale com o HR Brasil.", sources: [] }),
    ]);
    const events = await collect(askMaia({ ...base, ...fakeSupabase({ rpcError: { message: "boom" } }), claude }));
    const toolResult = (calls[1].messages as { content: unknown }[]).at(-1)!.content as { is_error: boolean; content: string }[];
    expect(toolResult[0]).toMatchObject({ is_error: true, content: "Search is not available right now." });
    expect(events.at(-1)).toMatchObject({ type: "answer", answered: false });
  });

  it("read_item refuses refs that were never searched", async () => {
    const { claude, calls } = fakeClaude([tool("read_item", { ref: "S1" }), final({ answered: false, answer: "…", sources: [] })]);
    await collect(askMaia({ ...base, ...fakeSupabase(), claude }));
    const toolResult = (calls[1].messages as { content: unknown }[]).at(-1)!.content as { is_error: boolean }[];
    expect(toolResult[0].is_error).toBe(true);
  });

  it("refusal and runaway loops end with an error event", async () => {
    const refused = fakeClaude([{ stop_reason: "refusal", content: [] }]);
    expect((await collect(askMaia({ ...base, ...fakeSupabase(), claude: refused.claude }))).at(-1)).toEqual({ type: "error", code: "refusal" });
    const looping = fakeClaude([tool("search_intranet", { query: "x" })]);
    expect((await collect(askMaia({ ...base, ...fakeSupabase(), claude: looping.claude }))).at(-1)).toEqual({ type: "error", code: "too_long" });
  });

  it("find_page sends people to the right tool, linked inline", async () => {
    const { claude, calls } = fakeClaude([
      tool("find_page", { query: "orçamento cliente Maximo" }),
      final({ answered: true, answer: "Use o [[S1]] e escolha Retail quote. [[S7]]", sources: [] }),
    ]);
    const events = await collect(askMaia({ ...base, question: "Preciso fazer um orçamento para um cliente Maximo", ...fakeSupabase(), claude }));
    const pages = JSON.parse(((calls[1].messages as { content: unknown }[]).at(-1)!.content as { content: string }[])[0].content);
    expect(pages[0]).toMatchObject({ ref: "S1", title: "Quote Builder", where: "intranet page" });
    expect(pages[0].what_it_does).toMatch(/quote/i);
    const answer = events.at(-1) as Extract<AskMaiaEvent, { type: "answer" }>;
    expect(answer.text).toBe("Use o [[S1]] e escolha Retail quote."); // unknown inline ref S7 removed
    expect(answer.sources).toEqual([{ ref: "S1", kind: "page", title: "Quote Builder", href: "/calculator" }]);
    expect(answer.answered).toBe(true);
  });

  it("a tool the person can't open: explained, never linked, with who to ask", async () => {
    const restricted = [{
      id: "t1", title: "Freight Rate Calculator", description: "Compares carrier rates for a shipment.",
      department_id: "logistics", department_name: "Logistics", head_name: "Ana Souza", head_title: "Logistics Director",
    }];
    const { claude, calls } = fakeClaude([
      tool("find_page", { query: "freight rate calculator" }),
      final({ answered: true, answer: "Peça ao seu gestor.", sources: ["S9", "S8", "S7", "S6", "S5", "S4", "S3", "S2", "S1"] }),
    ]);
    const manager = { full_name: "Bruno Lima", title: "Sales Manager" };
    const events = await collect(askMaia({ ...base, question: "freight rates", ...fakeSupabase({ restricted }), claude, manager }));
    const sent = calls[0] as { messages: { content: unknown }[] };
    expect(JSON.stringify(sent.messages)).toContain("This person's direct manager: Bruno Lima (Sales Manager)");
    const results = JSON.parse(((calls[1].messages as { content: unknown }[]).at(-1)!.content as { content: string }[])[0].content);
    const closed = results.find((r: { you_can_open: boolean }) => !r.you_can_open);
    expect(closed).toEqual({
      title: "Freight Rate Calculator", you_can_open: false, department: "Logistics",
      what_it_does: "Compares carrier rates for a shipment.",
      to_get_access: { ask_first: "Bruno Lima (Sales Manager)", who_approves: "Ana Souza (Logistics Director), Logistics" },
      department_page_ref: expect.stringMatching(/^S\d+$/),
    });
    expect(JSON.stringify(results)).not.toContain("t1"); // no id, no URL for a closed tool
    const answer = events.at(-1) as Extract<AskMaiaEvent, { type: "answer" }>;
    expect(answer.sources).toContainEqual({ ref: closed.department_page_ref, kind: "page", title: "Logistics", href: "/departments/logistics" });
  });

  it("the intranet's own pages are marked open, with access notes", async () => {
    const { claude, calls } = fakeClaude([tool("find_page", { query: "vendors fornecedor" }), final({ answered: true, answer: "[[S1]]", sources: [] })]);
    await collect(askMaia({ ...base, ...fakeSupabase(), claude }));
    const results = JSON.parse(((calls[1].messages as { content: unknown }[]).at(-1)!.content as { content: string }[])[0].content);
    expect(results[0]).toMatchObject({ title: "Vendors", you_can_open: true, access_note: expect.stringMatching(/Finance/) });
  });

  it("direct Claude API calls ask for server-side fallbacks", async () => {
    const { claude, calls } = fakeClaude([final({ answered: false, answer: "…", sources: [] })], true);
    await collect(askMaia({ ...base, ...fakeSupabase(), claude }));
    expect(calls[0]).toMatchObject({ fallbacks: "default", betas: ["server-side-fallback-2026-07-01"] });
  });
});
