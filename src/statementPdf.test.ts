import { it, expect } from "vitest";
import { PDFDocument } from "pdf-lib";
import { demoData } from "./demo";
import { applyReview, emptyReview } from "./monthEnd";
import {
  buildStatementPdf,
  statementPdfSections,
  statementExportStatus,
  StatementPdfInput,
} from "./statementPdf";
function fixture(): StatementPdfInput {
  const d = demoData();
  d.members[0].name = "José Müller";
  d.expenses = d.expenses.map((e) => ({ ...e, date: "2026-11-20" }));
  d.repayments = d.repayments.map((r) => ({ ...r, date: "2026-11-25" }));
  const statement = applyReview(
    emptyReview(),
    d,
    d.members[0].user_id,
    { type: "issue", id: "statement-one", month: "2026-11" },
    0,
    "2026-12-03T12:00:00Z",
  ).statements[0];
  statement.votes = [
    {
      member: d.members[0].id,
      decision: "changes",
      note: "Please check the groceries.",
      at: "2026-12-03T12:30:00Z",
    },
  ];
  return {
    statement,
    householdName: "Maple & Pine",
    currency: "USD",
    changed: false,
    superseded: false,
    exportedAt: "2026-12-03T13:00:00Z",
  };
}
it("exports the frozen statement values, share details, and individually identified reviews without modifying records", async () => {
  const input = fixture(),
    original = JSON.stringify(input),
    text = statementPdfSections(input)
      .flatMap((x) => x.lines)
      .join("\n");
  expect(text).toContain("Month: 2026-11 | Revision: 1");
  expect(text).toContain("José Müller");
  expect(text).toContain("Weekly grocery run");
  expect(text).toContain("Share -");
  expect(text).toContain("Opening:");
  expect(text).toContain("Closing:");
  expect(text).toContain("Method:");
  expect(text).toContain("Changes requested");
  expect(text).toContain("Awaiting review");
  expect(text).toContain("Please check the groceries.");
  expect(text).toContain("not proof that money was received");
  const bytes = await buildStatementPdf(input);
  expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
  const doc = await PDFDocument.load(bytes);
  expect(doc.getPageCount()).toBeGreaterThan(0);
  expect(doc.getTitle()).toBe("SplitCart statement 2026-11 revision 1");
  expect(JSON.stringify(input)).toBe(original);
});
it("marks changed and superseded exports clearly, and paginates long Unicode and unbroken text", async () => {
  const input = fixture();
  input.changed = true;
  expect(statementExportStatus(input)).toContain("LEDGER CHANGED");
  input.superseded = true;
  expect(statementExportStatus(input)).toContain("SUPERSEDED");
  const original = input.statement.snapshot.expenses[0];
  input.statement.snapshot.expenses = Array.from({ length: 45 }, (_, i) => ({
    ...original,
    id: `expense-${i}`,
    name: `Receipt ${i} 🧾 漢字 ` + "long".repeat(30),
  }));
  input.statement.votes[0].note = "Long note ".repeat(50);
  const doc = await PDFDocument.load(await buildStatementPdf(input));
  expect(doc.getPageCount()).toBeGreaterThan(4);
}, 15000);
