import { expect, it } from "vitest";
import { compareSpending, recommendedLimits } from "./spending";

it("compares expenses across years and normalizes historical dining labels", () => {
  const result = compareSpending(
    [
      { date: "2026-12-31", category: "Food & drinks", cents: 1400 },
      { date: "2027-01-01", category: "Dining", cents: 2900 },
      { date: "2026-12-20", category: "Groceries", cents: 3300 },
    ],
    "2027-01",
    "2026-12",
  );
  expect(result.first.total).toBe(2900);
  expect(result.second.rows[0].category).toBe("Groceries");
  expect(result.rows).toEqual([
    { category: "Dining", first: 2900, second: 1400 },
    { category: "Groceries", first: 0, second: 3300 },
  ]);
});

it("recommends limits from up to three completed months with records", () => {
  expect(
    recommendedLimits(
      [
        { date: "2026-12-01", category: "Dining", cents: 9999 },
        { date: "2026-11-01", category: "Dining", cents: 1700 },
        { date: "2026-10-01", category: "Rent", cents: 3000 },
        { date: "2026-08-01", category: "Groceries", cents: 2200 },
        { date: "2026-07-01", category: "Dining", cents: 9000 },
      ],
      "2026-12",
    ),
  ).toEqual([
    { category: "Groceries", cents: 1000 },
    { category: "Dining", cents: 1000 },
  ]);
});
