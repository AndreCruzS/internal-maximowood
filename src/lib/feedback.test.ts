import { describe, expect, it } from "vitest";
import { feedbackPage, feedbackRecipients, isPicture } from "./feedback";

describe("feedbackPage", () => {
  it("keeps intranet paths", () => {
    expect(feedbackPage("/travel")).toBe("/travel");
    expect(feedbackPage(" /departments/sales?tab=tools#x ")).toBe("/departments/sales?tab=tools#x");
  });

  it("turns a link to this site into its path", () => {
    expect(feedbackPage("https://intranet.test/people?q=ana", "https://intranet.test")).toBe("/people?q=ana");
  });

  it("drops other sites and odd paths", () => {
    expect(feedbackPage("https://evil.test/x", "https://intranet.test")).toBe("");
    expect(feedbackPage("https://intranet.test/x")).toBe("");
    expect(feedbackPage("//evil.test/x")).toBe("");
    expect(feedbackPage("/\\evil.test")).toBe("");
    expect(feedbackPage("javascript:alert(1)")).toBe("");
    expect(feedbackPage("travel")).toBe("");
    expect(feedbackPage(null)).toBe("");
  });

  it("ignores the feedback pages themselves", () => {
    expect(feedbackPage("/feedback")).toBe("");
    expect(feedbackPage("/feedback/new?from=/x")).toBe("");
    expect(feedbackPage("/feedbacks")).toBe("/feedbacks");
  });

  it("caps the length", () => {
    expect(feedbackPage(`/${"a".repeat(600)}`)).toHaveLength(500);
  });
});

describe("isPicture", () => {
  it("shows photos and screenshots, not SVG or files", () => {
    expect(isPicture("image/png")).toBe(true);
    expect(isPicture("image/jpeg")).toBe(true);
    expect(isPicture("image/webp")).toBe(true);
    expect(isPicture("image/svg+xml")).toBe(false);
    expect(isPicture("application/pdf")).toBe(false);
  });
});

describe("feedbackRecipients", () => {
  it("uses FEEDBACK_EMAIL when set, else the admins", () => {
    expect(feedbackRecipients(" a@x.com, b@x.com ,", ["admin@x.com"])).toEqual(["a@x.com", "b@x.com"]);
    expect(feedbackRecipients("", ["admin@x.com"])).toEqual(["admin@x.com"]);
    expect(feedbackRecipients(undefined, [])).toEqual([]);
  });
});
