import { PDFDocument } from "pdf-lib";
import { readFile } from "node:fs/promises";
import { test, expect, Page } from "@playwright/test";
const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
async function review(p: Page) {
  await p.getByRole("tab", { name: "Balances", exact: true }).click();
  await button(p, "Open month-end review").click();
}
async function login(p: Page, email: string) {
  await p.getByRole("tab", { name: "Household", exact: true }).click();
  await button(p, "Switch preview account").click();
  await p.getByLabel("Email address", { exact: true }).fill(email);
  await p.getByLabel("Password", { exact: true }).fill("splitcart-demo");
  await button(p, "Log in").click();
  await review(p);
}
test("expense consent, statement review, and payment receipt remain independent across accounts", async ({
  page,
}) => {
  await page.goto("/");
  await button(page, "Open sample household").click();
  await review(page);
  await page
    .getByLabel("Proposed expense name", { exact: true })
    .fill("New household supplies");
  await page
    .getByLabel("Proposed expense total", { exact: true })
    .fill("30.00");
  await button(page, "Submit expense for approval").click();
  await expect(
    page.getByText(/Proposed by Alex Morgan · Awaiting expense approval/),
  ).toBeVisible();
  await button(page, "Approve proposed expense New household supplies").click();
  await page
    .getByLabel("Statement month (YYYY-MM)", { exact: true })
    .fill("2026-10");
  await button(page, "Issue month-end statement").click();
  await expect(
    page.getByText("Statement 2026-10 · Revision 1", { exact: true }),
  ).toBeVisible();
  await button(page, "Approve statement 2026-10 revision 1").click();
  const before = await page.evaluate(() => {
    const d = JSON.parse(localStorage.getItem("splitcart-browser-preview-v1")!);
    return {
      expenses: d.expenses,
      repayments: d.repayments,
      cash: d.cashPayments,
    };
  });
  for (const email of ["jordan", "riley", "sam"]) {
    await login(page, `${email}@splitcart.demo`);
    await button(
      page,
      "Approve proposed expense New household supplies",
    ).click();
    await button(page, "Approve statement 2026-10 revision 1").click();
  }
  await expect(
    page.getByText(
      /Proposed by Alex Morgan · Expense approved — not a payment or recorded purchase/,
    ),
  ).toBeVisible();
  await expect(
    page.getByText("Approved by all reviewers", { exact: true }),
  ).toBeVisible();
  const downloadEvent = page.waitForEvent("download");
  await button(page, "Download statement PDF 2026-10 revision 1").click();
  const download = await downloadEvent;
  expect(download.suggestedFilename()).toMatch(
    /^splitcart-statement-2026-10-r1-.*\.pdf$/,
  );
  const bytes = await readFile((await download.path())!);
  expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
  const pdf = await PDFDocument.load(bytes);
  expect(pdf.getTitle()).toBe("SplitCart statement 2026-10 revision 1");
  expect(pdf.getPageCount()).toBeGreaterThan(0);
  const after = await page.evaluate(() => {
    const d = JSON.parse(localStorage.getItem("splitcart-browser-preview-v1")!);
    return {
      expenses: d.expenses,
      repayments: d.repayments,
      cash: d.cashPayments,
    };
  });
  expect(after).toEqual(before);
  await page.reload();
  await review(page);
  await expect(
    page.getByText("Approved by all reviewers", { exact: true }),
  ).toBeVisible();
  await page
    .getByLabel("Statement month (YYYY-MM)", { exact: true })
    .fill("2026-10");
  await button(page, "Issue month-end statement").click();
  await expect(
    page.getByText("Statement 2026-10 · Revision 2", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Superseded — review the latest revision", { exact: true }),
  ).toBeVisible();
  const historicalDownload = page.waitForEvent("download");
  await button(page, "Download statement PDF 2026-10 revision 1").click();
  expect((await historicalDownload).suggestedFilename()).toMatch(/2026-10-r1-/);
});
