import { describe, expect, it } from "vitest";
import { buildBrief, safeFileName, type ToolRequest } from "./toolRequests";

const request: ToolRequest = {
  id: "11111111-2222-4333-8444-555555555555", department_id: "logistics", company_id: "maximo", requested_by: "u1", requester_person_id: "p1",
  title: "Container tracker", problem: "We track containers in a spreadsheet.", users: "Logistics team", frequency: "Daily",
  steps: "1. Add a container\n2. Update ETA", inputs: "Container number, ETA", outputs: "A list everyone sees", data_needs: ["shared_records", "emails", "bogus"],
  approvals: "", notifications: "Sales gets an email when a container arrives", existing_links: "https://docs.google.com/x", success: "We stop using the sheet",
  urgency: "high", due_date: "2027-01-15", prototype_link_id: "l1", status: "new", admin_note: "", live_url: null,
  created_at: "2026-12-04T10:00:00Z", updated_at: "2026-12-04T10:00:00Z",
};

describe("buildBrief", () => {
  const brief = buildBrief({
    request, departmentName: "Logistics", companyName: "Maximo", requesterName: "Ana Test",
    files: [{ file_name: "sheet.xlsx", local: "files/sheet.xlsx", size: 2048 }],
    prototype: { title: "Tracker v1", local: "prototype.html" }, origin: "https://intranet.test",
  });

  it("carries what the department wrote and skips empty answers", () => {
    expect(brief).toContain("# Tool request: Container tracker");
    expect(brief).toContain("Ana Test on 2026-12-04");
    expect(brief).toContain("high · needed by 2027-01-15");
    expect(brief).toContain("1. Add a container\n2. Update ETA");
    expect(brief).not.toContain("### Approvals");
    expect(brief).not.toMatch(/\n{3,}/);
  });

  it("points to where each need lives in the codebase, ignoring unknown ones", () => {
    expect(brief).toContain("**Records the whole team sees:**");
    expect(brief).toContain("src/server/email.ts");
    expect(brief).not.toContain("bogus");
  });

  it("lists the files and the request page", () => {
    expect(brief).toContain("`prototype.html`");
    expect(brief).toContain("`files/sheet.xlsx` (2 KB)");
    expect(brief).toContain("https://intranet.test/tool-requests/11111111-2222-4333-8444-555555555555");
  });
});

describe("safeFileName", () => {
  it("makes names safe for storage and disk", () => {
    expect(safeFileName("Q3 report (final).XLSX")).toBe("Q3-report-final.xlsx");
    expect(safeFileName("Cotação ção.pdf")).toBe("Cotacao-cao.pdf");
    expect(safeFileName("../../etc/passwd")).toBe("passwd");
    expect(safeFileName("...")).toBe("file");
  });
});
