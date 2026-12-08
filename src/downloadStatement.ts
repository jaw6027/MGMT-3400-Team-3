import { downloadFile } from "./downloadFile";
import { buildStatementPdf, StatementPdfInput } from "./statementPdf";

export async function downloadStatement(input: StatementPdfInput) {
  const statement = input.statement;
  const id = statement.id.replace(/[^a-z0-9-]/gi, "");
  const filename = `splitcart-statement-${statement.month}-r${statement.revision}-${id}.pdf`;
  await downloadFile(
    await buildStatementPdf(input),
    filename,
    "application/pdf",
    "com.adobe.pdf",
    "Save month-end statement PDF",
  );
}
