import { Platform } from "react-native";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { buildStatementPdf, StatementPdfInput } from "./statementPdf";
export async function downloadStatement(input: StatementPdfInput) {
  const bytes = await buildStatementPdf(input),
    s = input.statement;
  const filename = `splitcart-statement-${s.month}-r${s.revision}-${s.id.replace(/[^a-z0-9-]/gi, "")}.pdf`;
  if (Platform.OS === "web") {
    const url = URL.createObjectURL(
      new Blob([Uint8Array.from(bytes).buffer], { type: "application/pdf" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } else {
    if (!(await Sharing.isAvailableAsync()))
      throw new Error("PDF saving and sharing are unavailable on this device.");
    const file = new File(Paths.cache, filename);
    if (file.exists) file.delete();
    file.write(bytes);
    await Sharing.shareAsync(file.uri, {
      mimeType: "application/pdf",
      UTI: "com.adobe.pdf",
      dialogTitle: "Save month-end statement PDF",
    });
  }
}
