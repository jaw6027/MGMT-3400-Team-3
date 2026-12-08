import { PDFDocument, PDFFont, rgb } from "pdf-lib/cjs";
import fontkit from "@pdf-lib/fontkit";
import { decode } from "base64-arraybuffer";
import { statementFont } from "./statementFont";

export type ReportSection = { heading: string; lines: string[] };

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
export async function buildReportPdf(input: {
  title: string;
  heading: string;
  subtitle: string;
  footer: string;
  exportedAt: string;
  sections: ReportSection[];
}): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(decode(statementFont), { subset: true });
  pdf.setTitle(input.title);
  pdf.setAuthor("SplitCart");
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
  for (const section of input.sections) {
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
    p.drawText(input.heading, {
      x: margin,
      y: height - 40,
      size: 17,
      font,
      color: rgb(0.16, 0.36, 0.25),
    });
    p.drawText(safeText(input.subtitle, font), {
      x: margin,
      y: height - 62,
      size: 10,
      font,
    });
    p.drawLine({
      start: { x: margin, y: height - 74 },
      end: { x: width - margin, y: height - 74 },
      thickness: 0.5,
      color: rgb(0.75, 0.8, 0.76),
    });
    p.drawText(`Page ${i + 1} of ${pages.length} | ${input.footer}`, {
      x: margin,
      y: 34,
      size: 8,
      font,
    });
  });
  return pdf.save();
}
