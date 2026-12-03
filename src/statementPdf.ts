// Use the CommonJS build: Metro cannot initialize tslib’s Node ESM default wrapper.
import { PDFDocument, PDFFont, rgb } from "pdf-lib/cjs";
import fontkit from "@pdf-lib/fontkit";
import { decode } from "base64-arraybuffer";
import { money } from "./core";
import { Statement, statementTotals, statementStatus } from "./monthEnd";
import { statementFont } from "./statementFont";
export type StatementPdfInput = {
  statement: Statement;
  householdName: string;
  currency: string;
  changed: boolean;
  superseded: boolean;
  exportedAt: string;
};
export function statementExportStatus(
  input: Pick<StatementPdfInput, "statement" | "changed" | "superseded">,
) {
  if (input.superseded)
    return "SUPERSEDED - a newer revision exists. Previous approvals cover only this snapshot.";
  if (input.changed)
    return "LEDGER CHANGED - issue a new revision. Previous approvals do not cover the changed records.";
  return statementStatus(input.statement);
}
export function statementPdfSections(
  input: StatementPdfInput,
): { heading: string; lines: string[] }[] {
  const { statement: s, householdName, currency, exportedAt } = input,
    t = statementTotals(s),
    fmt = (n: number) => money(n, currency),
    name = (id: string) =>
      s.snapshot.members.find((m) => m.id === id)?.name || "Former roommate";
  return [
    {
      heading: "Statement record",
      lines: [
        `Household (at export): ${householdName}`,
        `Month: ${s.month} | Revision: ${s.revision}`,
        `Statement reference: ${s.id}`,
        `Issued: ${s.issued} | Issued by: ${name(s.author)}`,
        `Exported: ${exportedAt} (UTC)`,
        `Review status at export: ${statementExportStatus(input)}`,
      ],
    },
    {
      heading: "What this statement means",
      lines: [
        "This is a frozen month-end record, not proof that money was received. Expense approval is agreement to a proposed cost; statement approval is acknowledgement of this snapshot. Payment receipt confirmation is a separate action by the receiving roommate.",
        "Only recorded expenses and repayments are included. Proposed costs, scheduled dues, unconfirmed outside payments and card processing fees are excluded. Positive balances mean the roommate is owed money; negative balances mean they owe.",
      ],
    },
    {
      heading: `Monthly totals (${currency})`,
      lines: [
        `Recorded expenses: ${fmt(t.spent)}`,
        `Recorded repayments: ${fmt(t.paid)}`,
      ],
    },
    {
      heading: "Roommate balances",
      lines: s.snapshot.members.map(
        (m) =>
          `${m.name} | Opening: ${fmt(t.opening[m.id] || 0)} | Closing: ${fmt(t.closing[m.id] || 0)}`,
      ),
    },
    {
      heading: "Expense details and shares",
      lines: t.monthly.length
        ? t.monthly.flatMap((e) => [
            `${e.date} | ${e.name} | ${e.category} | ${fmt(e.cents)}`,
            `Paid by: ${name(e.paid_by)}`,
            ...e.shares.map(
              (a) => `Share - ${name(a.member_id)}: ${fmt(a.cents)}`,
            ),
          ])
        : ["No recorded expenses this month."],
    },
    {
      heading: "Recorded repayment details",
      lines: t.payments.length
        ? t.payments.map(
            (r) =>
              `${r.date} | ${name(r.from_id)} to ${name(r.to_id)} | ${fmt(r.cents)} | Method: ${r.method || "other"}`,
          )
        : ["No recorded repayments this month."],
    },
    {
      heading: "Individual statement reviews",
      lines: s.participants.flatMap((id) => {
        const v = s.votes.find((v) => v.member === id);
        return [
          `${name(id)}: ${!v ? "Awaiting review" : v.decision === "approve" ? "Approved statement" : "Changes requested"}`,
          ...(v ? [`Reviewed: ${v.at}`, `Note: ${v.note || "(none)"}`] : []),
        ];
      }),
    },
    {
      heading: "Snapshot and review history",
      lines: [
        "This PDF captures the selected revision and review decisions at export. Later decisions or ledger changes will not update this file. Older or changed revisions remain historical records. This document is not a payment receipt or a tax certification.",
        "Times above use the stored ISO timestamps (UTC). Unsupported font characters are shown as [U+codepoint] so they are not silently omitted.",
      ],
    },
  ];
}
function safeText(text: string, font: PDFFont) {
  const supported = new Set(font.getCharacterSet());
  return Array.from(text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, " "))
    .map((c) =>
      c === "\n" || c === "\r" || supported.has(c.codePointAt(0)!)
        ? c
        : `[U+${c.codePointAt(0)!.toString(16).toUpperCase()}]`,
    )
    .join("");
}
function wrap(text: string, font: PDFFont, size: number, width: number) {
  const lines: string[] = [];
  for (const paragraph of text.replace(/\r\n?/g, "\n").split("\n")) {
    let line = "";
    for (const word of paragraph.split(/\s+/)) {
      const candidate = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= width) {
        line = candidate;
        continue;
      }
      if (line) {
        lines.push(line);
        line = "";
      }
      for (const c of Array.from(word)) {
        if (line && font.widthOfTextAtSize(line + c, size) > width) {
          lines.push(line);
          line = "";
        }
        line += c;
      }
    }
    lines.push(line);
  }
  return lines;
}
export async function buildStatementPdf(
  input: StatementPdfInput,
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(decode(statementFont), { subset: true });
  pdf.setTitle(
    `SplitCart statement ${input.statement.month} revision ${input.statement.revision}`,
  );
  pdf.setAuthor("SplitCart");
  pdf.setSubject("Month-end statement - not proof of payment");
  const stamp = new Date(input.exportedAt);
  if (!Number.isNaN(stamp.getTime())) {
    pdf.setCreationDate(stamp);
    pdf.setModificationDate(stamp);
  }
  const width = 595.28,
    height = 841.89,
    margin = 44;
  let page = pdf.addPage([width, height]),
    y = height - 100;
  const newPage = () => {
    page = pdf.addPage([width, height]);
    y = height - 100;
  };
  for (const section of statementPdfSections(input)) {
    if (y < 130) newPage();
    y -= 12;
    for (const line of wrap(
      safeText(section.heading, font),
      font,
      12,
      width - margin * 2,
    )) {
      page.drawText(line, {
        x: margin,
        y,
        size: 12,
        font,
        color: rgb(0.16, 0.36, 0.25),
      });
      y -= 18;
    }
    for (const paragraph of section.lines) {
      for (const line of wrap(
        safeText(paragraph, font),
        font,
        10,
        width - margin * 2,
      )) {
        if (y < 70) newPage();
        page.drawText(line, {
          x: margin,
          y,
          size: 10,
          font,
          color: rgb(0.12, 0.17, 0.14),
        });
        y -= 15;
      }
      y -= 5;
    }
  }
  const pages = pdf.getPages();
  pages.forEach((p, i) => {
    p.drawText("SplitCart | Month-end statement", {
      x: margin,
      y: height - 40,
      size: 17,
      font,
      color: rgb(0.16, 0.36, 0.25),
    });
    p.drawText(
      safeText(
        `${input.statement.month} | Revision ${input.statement.revision}`,
        font,
      ),
      { x: margin, y: height - 62, size: 10, font },
    );
    p.drawLine({
      start: { x: margin, y: height - 74 },
      end: { x: width - margin, y: height - 74 },
      thickness: 0.5,
      color: rgb(0.75, 0.8, 0.76),
    });
    p.drawText(
      `Page ${i + 1} of ${pages.length} | Statement approval is not payment receipt confirmation.`,
      { x: margin, y: 34, size: 8, font },
    );
  });
  return pdf.save();
}
