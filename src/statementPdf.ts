import { buildReportPdf } from "./reportPdf";
import { money } from "./core";
import { Statement, statementTotals, statementStatus } from "./monthEnd";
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
export function buildStatementPdf(
  input: StatementPdfInput,
): Promise<Uint8Array> {
  return buildReportPdf({
    title: `SplitCart statement ${input.statement.month} revision ${input.statement.revision}`,
    heading: "SplitCart | Month-end statement",
    subtitle: `${input.statement.month} | Revision ${input.statement.revision}`,
    footer: "Statement approval is not payment receipt confirmation.",
    exportedAt: input.exportedAt,
    sections: statementPdfSections(input),
  });
}
