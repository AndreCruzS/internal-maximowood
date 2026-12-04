import { describe, expect, it } from "vitest";
import { descendants, inferLevel, levelOf } from "@/lib/orgLevels";

describe("inferLevel", () => {
  it.each([
    ["CEO & Sócio", 1], ["COO & Sócio", 1], ["Presidente US4 & Sócio", 1], ["Sócia", 1], ["Managing Partner", 1], ["Co-founder", 1],
    ["CFO", 2], ["CEO", 2], ["Chief Technology Officer", 2], ["Presidente US4", 1], ["Presidente", 1], ["President", 1],
    ["Diretor de Marketing", 3], ["Diretora Comercial", 3], ["Director of IT", 3], ["VP of Sales", 3], ["Vice President, Operations", 3], ["Vice-Presidente Comercial", 3],
    ["Gestora de Vendas", 4], ["Gestor de Marca - Lumber Plus", 4], ["Head of IT", 4], ["Gerente de Operaciones", 4],
    ["Coordenadora de Vendas", 5], ["Lead de Design", 5], ["Supervisor", 5],
    ["Analista Financeiro", 6], ["Especialista em Desenvolvimento de Negócios", 6], ["Recursos Humanos", 6], ["Assistente de Exportação", 6], ["Partnerships Analyst", 6],
    ["Estagiário de Design", 7], ["Marketing Intern", 7],
  ])("%s → %i", (title, level) => expect(inferLevel(title)).toBe(level));
  it("lets an explicit level win", () => {
    expect(levelOf({ title: "Gestora de Projetos JR", level: 5 })).toBe(5);
    expect(levelOf({ title: "Gestora de Projetos JR", level: null })).toBe(4);
  });
});

describe("descendants", () => {
  it("collects the whole branch", () => {
    const ps = [{ id: "a", reports_to: null }, { id: "b", reports_to: "a" }, { id: "c", reports_to: "b" }, { id: "d", reports_to: null }];
    expect([...descendants("a", ps)].sort()).toEqual(["a", "b", "c"]);
    expect([...descendants("d", ps)]).toEqual(["d"]);
  });
});
