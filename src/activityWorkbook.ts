import { strToU8, zipSync } from "fflate";
import type { ActivityTable } from "./activityExport";

const office = "http://schemas.openxmlformats.org";
const spreadsheet = office + "/spreadsheetml/2006/main";
const documentRels = office + "/officeDocument/2006/relationships";
const packageRels = office + "/package/2006/relationships";
const content = "application/vnd.openxmlformats-officedocument.spreadsheetml";
const header = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const escape = (text: string) =>
  text
    .replace(
      /[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu,
      "�",
    )
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/\r/g, "&#13;")
    .replace(/_x([0-9a-f]{4})_/gi, "_x005F_x$1_");

function columnName(index: number) {
  let name = "";
  for (let n = index + 1; n; n = Math.floor((n - 1) / 26))
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}

export function buildActivityWorkbook(tables: ActivityTable[]) {
  const files: Record<string, Uint8Array> = {};
  const add = (path: string, xml: string) => {
    files[path] = strToU8(header + xml);
  };
  const sheetPath = (i: number) => `worksheets/sheet${i + 1}.xml`;
  add(
    "[Content_Types].xml",
    `<Types xmlns="${office}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${content}.sheet.main+xml"/>${tables.map((_, i) => `<Override PartName="/xl/${sheetPath(i)}" ContentType="${content}.worksheet+xml"/>`).join("")}</Types>`,
  );
  add(
    "_rels/.rels",
    `<Relationships xmlns="${packageRels}"><Relationship Id="rId1" Type="${documentRels}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  );
  add(
    "xl/_rels/workbook.xml.rels",
    `<Relationships xmlns="${packageRels}">${tables.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${documentRels}/worksheet" Target="${sheetPath(i)}"/>`).join("")}</Relationships>`,
  );
  add(
    "xl/workbook.xml",
    `<workbook xmlns="${spreadsheet}" xmlns:r="${documentRels}"><sheets>${tables.map((t, i) => `<sheet name="${escape(t.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`,
  );
  tables.forEach((table, i) => {
    const rows = [table.columns, ...table.rows].map((row, rowIndex) => {
      const rowNumber = rowIndex + 1;
      const cells = row.map((value, column) => {
        if (value == null || value === "") return "";
        const ref = columnName(column) + rowNumber;
        if (typeof value === "number")
          return `<c r="${ref}"><v>${value}</v></c>`;
        if (typeof value === "boolean")
          return `<c r="${ref}" t="b"><v>${Number(value)}</v></c>`;
        return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escape(value)}</t></is></c>`;
      });
      return `<row r="${rowNumber}">${cells.join("")}</row>`;
    });
    const widths = table.columns.map((label, j) => {
      const ideal = Math.max(
        label.length + 3,
        Math.min(
          44,
          Math.max(
            16,
            ...table.rows
              .slice(0, 50)
              .map((row) => String(row[j] ?? "").length + 2),
          ),
        ),
      );
      return `<col min="${j + 1}" max="${j + 1}" width="${ideal}" customWidth="1"/>`;
    });
    const range = `A1:${columnName(table.columns.length - 1)}${rows.length}`;
    add(
      "xl/" + sheetPath(i),
      `<worksheet xmlns="${spreadsheet}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.join("")}</cols><sheetData>${rows.join("")}</sheetData><autoFilter ref="${range}"/></worksheet>`,
    );
  });
  return zipSync(files, { level: 6 });
}
