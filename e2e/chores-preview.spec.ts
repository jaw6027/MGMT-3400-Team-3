import { test, expect, Page } from "@playwright/test";
const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await button(page, "Open sample household").click();
  await page.getByRole("tab", { name: "Chore Tracker", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Chore Tracker", exact: true }),
  ).toBeVisible();
});
test("spreadsheet chores rotate, persist, and expose a dated history across separate logins", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await button(page, "Add chore").click();
  await page.getByLabel("Find a chore", { exact: true }).fill("Trash");
  await button(page, "Take Out Trash").click();
  await button(page, "Biweekly").click();
  await button(page, "Take turns").click();
  await button(page, "Save chore").click();
  await expect(page.getByRole("alert")).toContainText(
    "Choose current household members",
  );
  await button(page, "Alex Morgan").click();
  await button(page, "Jordan Lee").click();
  await page
    .getByLabel("Next due date (YYYY-MM-DD)", { exact: true })
    .fill("2026-01-01");
  await button(page, "Save chore").click();
  await expect(
    page.getByText("Assigned to Alex Morgan", { exact: true }),
  ).toBeVisible();
  await button(page, "Log completion for Take Out Trash").click();
  await page
    .getByLabel("Completed on (YYYY-MM-DD)", { exact: true })
    .fill("2026-01-02");
  await expect(
    page.getByText("Next: Jordan Lee · due 2026-01-16", { exact: true }),
  ).toBeVisible();
  await button(page, "Save completion").click();
  await expect(
    page.getByText("Assigned to Jordan Lee", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await page.getByRole("tab", { name: "Chore Tracker", exact: true }).click();
  await expect(
    page.getByText("Assigned to Jordan Lee", { exact: true }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Household", exact: true }).click();
  await button(page, "Switch preview account").click();
  await page
    .getByLabel("Email address", { exact: true })
    .fill("jordan@splitcart.demo");
  await page.getByLabel("Password", { exact: true }).fill("splitcart-demo");
  await button(page, "Log in").click();
  await page.getByRole("tab", { name: "Chore Tracker", exact: true }).click();
  await button(page, "Log completion for Take Out Trash").click();
  await page
    .getByLabel("Completed on (YYYY-MM-DD)", { exact: true })
    .fill("2026-01-03");
  await button(page, "Save completion").click();
  await expect(
    page.getByText("Assigned to Alex Morgan", { exact: true }),
  ).toBeVisible();
  await button(page, "Completion history").click();
  await expect(
    page.getByText("Jordan Lee completed this on 2026-01-03.", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Alex Morgan completed this on 2026-01-02.", {
      exact: true,
    }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});
test("custom fixed chores support validation, undo, editing, archive and restore", async ({
  page,
}) => {
  await button(page, "Custom chore").click();
  await page
    .getByLabel("Chore name", { exact: true })
    .fill("Water balcony plants");
  await button(page, "Monthly").click();
  await button(page, "Sam Rivera").click();
  await page
    .getByLabel("Next due date (YYYY-MM-DD)", { exact: true })
    .fill("2026-01-31");
  await button(page, "Save chore").click();
  await button(page, "Log completion for Water balcony plants").click();
  await page
    .getByLabel("Completed on (YYYY-MM-DD)", { exact: true })
    .fill("2999-01-01");
  await button(page, "Save completion").click();
  await expect(page.getByRole("alert")).toContainText("today");
  await page
    .getByLabel("Completed on (YYYY-MM-DD)", { exact: true })
    .fill("2026-01-31");
  await expect(
    page.getByText("Next: Sam Rivera · due 2026-02-28", { exact: true }),
  ).toBeVisible();
  await button(page, "Save completion").click();
  await button(page, "Completion history").click();
  await button(page, "Undo my completion").click();
  await button(page, "Confirm undo").click();
  await expect(
    page.getByText("Water balcony plants · Undone", { exact: true }),
  ).toBeVisible();
  await button(page, "Upcoming").click();
  await expect(
    page.getByText("Overdue · 2026-01-31", { exact: true }),
  ).toBeVisible();
  await button(page, "Edit Water balcony plants").click();
  await page.getByLabel("Chore name", { exact: true }).fill("Water all plants");
  await button(page, "Daily").click();
  await button(page, "Save chore").click();
  await button(page, "Archive Water all plants").click();
  await button(page, "Archive chore").click();
  await expect(button(page, "Log completion for Water all plants")).toHaveCount(
    0,
  );
  await button(page, "Archived").click();
  await button(page, "Restore Water all plants").click();
  await button(page, "Restore chore").click();
  await button(page, "Upcoming").click();
  await expect(
    page.getByText("Water all plants", { exact: true }),
  ).toBeVisible();
});

test("a one-time custom chore stays in history without scheduling another turn", async ({
  page,
}) => {
  const name = "Put up Christmas lights";
  await button(page, "Custom chore").click();
  await page.getByLabel("Chore name", { exact: true }).fill(name);
  await button(page, "One-time").click();
  await expect(button(page, "Take turns")).toHaveCount(0);
  await button(page, "Jordan Lee").click();
  await page
    .getByLabel("Due date (YYYY-MM-DD)", { exact: true })
    .fill("2026-01-01");
  await button(page, "Save chore").click();
  await expect(
    page.getByText("Assigned to Jordan Lee", { exact: true }),
  ).toBeVisible();

  const log = button(page, `Log completion for ${name}`);
  await log.click();
  await page
    .getByLabel("Completed on (YYYY-MM-DD)", { exact: true })
    .fill("2026-01-02");
  await expect(
    page.getByText("Saving will mark this one-time task complete."),
  ).toBeVisible();
  await button(page, "Save completion").click();
  await expect(log).toHaveCount(0);
  await page.reload();
  await page.getByRole("tab", { name: "Chore Tracker", exact: true }).click();
  await expect(log).toHaveCount(0);
  await button(page, "Completion history").click();
  await expect(page.getByText(name, { exact: true })).toBeVisible();
  await expect(
    page.getByText("Alex Morgan completed this on 2026-01-02."),
  ).toBeVisible();
  await expect(page.getByText("One-time · Fixed member")).toBeVisible();
  await button(page, "Undo my completion").click();
  await button(page, "Confirm undo").click();
  await expect(
    page.getByText(`${name} · Undone`, { exact: true }),
  ).toBeVisible();
  await button(page, "Upcoming").click();
  await expect(log).toBeVisible();
});

test("a yearly custom chore returns on the same seasonal date after a late completion", async ({
  page,
}) => {
  const name = "Put up Christmas lights";
  await button(page, "Custom chore").click();
  await page.getByLabel("Chore name", { exact: true }).fill(name);
  await button(page, "Yearly").click();
  await button(page, "Alex Morgan").click();
  await page
    .getByLabel("Next due date (YYYY-MM-DD)", { exact: true })
    .fill("2025-12-01");
  await button(page, "Save chore").click();
  await button(page, `Log completion for ${name}`).click();
  await page
    .getByLabel("Completed on (YYYY-MM-DD)", { exact: true })
    .fill("2025-12-05");
  await expect(
    page.getByText("Next: Alex Morgan · due 2026-12-01", { exact: true }),
  ).toBeVisible();
  await button(page, "Save completion").click();
  await expect(
    page.getByText("Yearly · Fixed member", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await page.getByRole("tab", { name: "Chore Tracker", exact: true }).click();
  await button(page, `Edit ${name}`).click();
  await expect(
    page.getByLabel("Next due date (YYYY-MM-DD)", { exact: true }),
  ).toHaveValue("2026-12-01");
  await expect(button(page, "Yearly")).toHaveAttribute("aria-pressed", "true");
});

test("roommates can share a chore and record one completion with the people who helped", async ({
  page,
}) => {
  const name = "Put up Christmas lights together";
  await button(page, "Custom chore").click();
  await page.getByLabel("Chore name", { exact: true }).fill(name);
  await button(page, "One-time").click();
  await button(page, "Work together").click();
  await button(page, "Jordan Lee").click();
  await button(page, "Save chore").click();
  await expect(page.getByRole("alert")).toContainText("at least two roommates");
  await button(page, "Sam Rivera").click();
  await button(page, "Save chore").click();
  await expect(
    page.getByText("Assigned to Jordan Lee and Sam Rivera", { exact: true }),
  ).toBeVisible();

  const log = button(page, `Log completion for ${name}`);
  await log.click();
  await expect(button(page, "Jordan Lee")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(button(page, "Sam Rivera")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await button(page, "Sam Rivera").click();
  await button(page, "Riley Chen").click();
  await page
    .getByLabel("Completed on (YYYY-MM-DD)", { exact: true })
    .fill("2026-01-02");
  await button(page, "Save completion").click();
  await expect(log).toHaveCount(0);

  await page.reload();
  await page.getByRole("tab", { name: "Chore Tracker", exact: true }).click();
  await button(page, "Completion history").click();
  await expect(page.getByText(name, { exact: true })).toHaveCount(1);
  await expect(
    page.getByText("Jordan Lee and Riley Chen completed this on 2026-01-02.", {
      exact: true,
    }),
  ).toBeVisible();
  await button(page, "Undo my completion").click();
  await button(page, "Confirm undo").click();
  await expect(
    page.getByText(`${name} · Undone`, { exact: true }),
  ).toBeVisible();
  await button(page, "Upcoming").click();
  await expect(log).toBeVisible();
});
