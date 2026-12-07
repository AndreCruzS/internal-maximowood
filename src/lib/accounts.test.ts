import { describe, expect, it } from "vitest";
import { personForEmail, type AccountPerson } from "./accounts";

const p = (id: string, email: string | null, alt: string[] = [], user_id: string | null = `u-${id}`, active = true): AccountPerson => ({ id, user_id, active, email, alt_emails: alt });

describe("personForEmail", () => {
  const people = [
    p("anna", "anna.miguel@gmxgroup.com"),
    p("ane", "ane.rambo@gmxgroup.com", ["ane@lumberplus.com"]),
    p("leo", "leonardo.miguel@maximowood.com"),
    p("new", "nathalia.chaves@maximowood.com", [], null),
  ];
  it("matches the main email and other emails, case-insensitively", () => {
    expect(personForEmail("Anna.Miguel@GMXgroup.com", people)).toEqual({ person: people[0], learned: false });
    expect(personForEmail("ane@lumberplus.com", people)?.person.id).toBe("ane");
  });
  it("learns the same handle on another company domain", () => {
    expect(personForEmail("anna.miguel@maximowood.com", people)).toEqual({ person: people[0], learned: true });
    expect(personForEmail("leonardo.miguel@gmxgroup.com", people)?.person.id).toBe("leo");
  });
  it("doesn't guess for outside domains, people with no account, or ambiguous handles", () => {
    expect(personForEmail("anna.miguel@gmail.com", people)).toBeNull();
    expect(personForEmail("nathalia.chaves@gmxgroup.com", people)).toBeNull();
    expect(personForEmail("j.lo@gmxgroup.com", [p("a", "j.lo@maximowood.com"), p("b", "j.lo@lumberplus.com")])).toBeNull();
    expect(personForEmail("someone@gmxgroup.com", people)).toBeNull();
  });
  it("ignores inactive people when guessing", () => {
    expect(personForEmail("old.name@gmxgroup.com", [p("x", "old.name@maximowood.com", [], "u", false)])).toBeNull();
  });
});
