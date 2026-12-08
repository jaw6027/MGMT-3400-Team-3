import { strFromU8, unzipSync } from "fflate";
import { expect, it } from "vitest";
import { buildActivityWorkbook } from "./activityWorkbook";

it("writes numeric amounts and preserves text without executing formulas", () => {
  const files = unzipSync(
    buildActivityWorkbook([
      {
        name: "Expenses",
        columns: ["Title", "Amount"],
        rows: [["=1+1 & Café", 2.45]],
      },
    ]),
  );
  const sheet = strFromU8(files["xl/worksheets/sheet1.xml"]);
  expect(sheet).toContain(
    '<c r="A2" t="inlineStr"><is><t xml:space="preserve">=1+1 &amp; Café',
  );
  expect(sheet).toContain('<c r="B2"><v>2.45</v></c>');
  expect(sheet).not.toContain("<f>");
  expect(strFromU8(files["xl/workbook.xml"])).toContain('name="Expenses"');
});
