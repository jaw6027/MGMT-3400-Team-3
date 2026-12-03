import { it, expect } from "vitest";
import { demoData } from "./demo";
import {
  applyReview,
  emptyReview,
  statementChanged,
  statementTotals,
  statementStatus,
} from "./monthEnd";
it("requires each participant to approve a fixed proposal without recording spending or payments", () => {
  const d = demoData(),
    users = d.members.map((m) => m.user_id);
  const initial = JSON.stringify(d);
  let s = applyReview(
    emptyReview(),
    d,
    users[0],
    {
      type: "propose",
      id: "proposal",
      name: "New supplies",
      cents: 3000,
      date: "2026-11-25",
    },
    0,
  );
  s = applyReview(
    s,
    d,
    users[1],
    {
      type: "proposal_vote",
      id: "proposal",
      decision: "changes",
      note: "Please compare prices",
    },
    s.version,
  );
  expect(s.proposals[0].status).toBe("changes");
  for (const user of users)
    s = applyReview(
      s,
      d,
      user,
      { type: "proposal_vote", id: "proposal", decision: "approve", note: "" },
      s.version,
    );
  expect(s.proposals[0].status).toBe("approved");
  expect(JSON.stringify(d)).toBe(initial);
  expect(() =>
    applyReview(
      s,
      d,
      "outsider",
      { type: "cancel", id: "proposal" },
      s.version,
    ),
  ).toThrow("active household");
  expect(() =>
    applyReview(s, d, users[0], { type: "cancel", id: "proposal" }, 0),
  ).toThrow("Refresh");
});
it("freezes month-end balances, rejects stale approvals and preserves old revisions", () => {
  const d = demoData();
  d.expenses = d.expenses.map((e, i) => ({
    ...e,
    date: i ? "2026-11-15" : "2026-10-15",
  }));
  d.repayments = d.repayments.map((r) => ({ ...r, date: "2026-11-20" }));
  let s = applyReview(
    emptyReview(),
    d,
    d.members[0].user_id,
    { type: "issue", id: "s1", month: "2026-11" },
    0,
    "2026-12-03T12:00:00Z",
  );
  const totals = statementTotals(s.statements[0]);
  expect(totals.monthly).toHaveLength(d.expenses.length - 1);
  expect(Object.values(totals.closing).reduce((a, b) => a + b, 0)).toBe(0);
  for (const m of d.members)
    s = applyReview(
      s,
      d,
      m.user_id,
      { type: "statement_vote", id: "s1", decision: "approve", note: "" },
      s.version,
    );
  expect(statementStatus(s.statements[0])).toBe("Approved by all reviewers");
  d.expenses[0].name = "Corrected description";
  expect(statementChanged(s.statements[0], d)).toBe(true);
  expect(() =>
    applyReview(
      s,
      d,
      d.members[0].user_id,
      { type: "statement_vote", id: "s1", decision: "approve", note: "" },
      s.version,
    ),
  ).toThrow("new revision");
  s = applyReview(
    s,
    d,
    d.members[0].user_id,
    { type: "issue", id: "s2", month: "2026-11" },
    s.version,
    "2026-12-03T12:00:00Z",
  );
  expect(s.statements[1].votes).toHaveLength(0);
  expect(s.statements[0].votes).toHaveLength(d.members.length);
  expect(s.statements[1].revision).toBe(2);
  expect(() =>
    applyReview(
      s,
      d,
      d.members[0].user_id,
      { type: "issue", id: "s3", month: "2026-12" },
      s.version,
      "2026-12-03T12:00:00Z",
    ),
  ).toThrow("completed month");
});
