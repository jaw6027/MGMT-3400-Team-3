import { Data, Expense, Repayment, Member, balances, validDate } from "./core";
export type ReviewVote = {
  member: string;
  decision: "approve" | "changes";
  note: string;
  at: string;
};
export type Proposal = {
  id: string;
  name: string;
  cents: number;
  date: string;
  author: string;
  participants: string[];
  votes: ReviewVote[];
  status: "pending" | "approved" | "changes" | "cancelled";
};
export type Statement = {
  id: string;
  month: string;
  revision: number;
  issued: string;
  author: string;
  participants: string[];
  votes: ReviewVote[];
  snapshot: ReviewSnapshot;
};
export type MonthReview = {
  version: number;
  proposals: Proposal[];
  statements: Statement[];
};
export type ReviewSnapshot = {
  members: Member[];
  expenses: Expense[];
  repayments: Repayment[];
};
export type ReviewCommand =
  | { type: "propose"; id: string; name: string; cents: number; date: string }
  | {
      type: "proposal_vote" | "statement_vote";
      id: string;
      decision: "approve" | "changes";
      note: string;
    }
  | { type: "cancel"; id: string }
  | { type: "issue"; id: string; month: string };
export const emptyReview = (): MonthReview => ({
  version: 0,
  proposals: [],
  statements: [],
});
export function reviewSnapshot(
  d: Pick<Data, "members" | "expenses" | "repayments">,
  month: string,
): ReviewSnapshot {
  return {
    members: d.members
      .map((m) => ({
        id: m.id,
        user_id: m.user_id,
        name: m.name,
        left_at: m.left_at || null,
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    expenses: d.expenses
      .filter((e) => e.date.slice(0, 7) <= month)
      .map(
        (e) =>
          ({
            id: e.id,
            name: e.name,
            cents: e.cents,
            date: e.date,
            paid_by: e.paid_by,
            category: e.category,
            shares: e.shares
              .map((s) => ({ member_id: s.member_id, cents: s.cents }))
              .sort((a, b) => a.member_id.localeCompare(b.member_id)),
          }) as Expense,
      )
      .sort((a, b) => a.id.localeCompare(b.id)),
    repayments: d.repayments
      .filter((r) => r.date.slice(0, 7) <= month)
      .map(
        (r) =>
          ({
            id: r.id,
            from_id: r.from_id,
            to_id: r.to_id,
            cents: r.cents,
            date: r.date,
            method: r.method || "other",
          }) as Repayment,
      )
      .sort((a, b) => a.id.localeCompare(b.id)),
  };
}
export const statementChanged = (
  s: Statement,
  d: Pick<Data, "members" | "expenses" | "repayments">,
) =>
  JSON.stringify(reviewSnapshot(s.snapshot, s.month)) !==
  JSON.stringify(reviewSnapshot(d, s.month));
export function statementTotals(s: Statement) {
  const monthly = s.snapshot.expenses.filter(
      (e) => e.date.slice(0, 7) === s.month,
    ),
    payments = s.snapshot.repayments.filter(
      (r) => r.date.slice(0, 7) === s.month,
    );
  return {
    monthly,
    payments,
    spent: monthly.reduce((n, e) => n + e.cents, 0),
    paid: payments.reduce((n, r) => n + r.cents, 0),
    opening: balances(
      s.snapshot.members,
      s.snapshot.expenses.filter((e) => e.date.slice(0, 7) < s.month),
      s.snapshot.repayments.filter((r) => r.date.slice(0, 7) < s.month),
    ),
    closing: balances(
      s.snapshot.members,
      s.snapshot.expenses,
      s.snapshot.repayments,
    ),
  };
}
export const statementStatus = (s: Statement) =>
  s.votes.some((v) => v.decision === "changes")
    ? "Changes requested"
    : s.participants.every((id) =>
          s.votes.some((v) => v.member === id && v.decision === "approve"),
        )
      ? "Approved by all reviewers"
      : "Awaiting statement approval";
export function applyReview(
  old: MonthReview,
  d: Pick<Data, "members" | "expenses" | "repayments">,
  user: string,
  cmd: ReviewCommand,
  expected: number,
  now = new Date().toISOString(),
): MonthReview {
  const self = d.members.find((m) => m.user_id === user && !m.left_at);
  if (!self) throw new Error("Only active household members can review.");
  if (old.version !== expected)
    throw new Error("Review changed. Refresh and try again.");
  const s: MonthReview = JSON.parse(JSON.stringify(old));
  if (cmd.type === "propose") {
    if (
      !cmd.id ||
      s.proposals.some((p) => p.id === cmd.id) ||
      !cmd.name.trim() ||
      cmd.name.trim().length > 120 ||
      !Number.isSafeInteger(cmd.cents) ||
      cmd.cents <= 0 ||
      cmd.cents > 100000000 ||
      !validDate(cmd.date)
    )
      throw new Error(
        "Enter a unique proposal, name, valid date and positive amount.",
      );
    s.proposals.push({
      id: cmd.id,
      name: cmd.name.trim(),
      cents: cmd.cents,
      date: cmd.date,
      author: self.id,
      participants: d.members.filter((m) => !m.left_at).map((m) => m.id),
      votes: [],
      status: "pending",
    });
  } else if (cmd.type === "issue") {
    if (
      !/^\d{4}-(0[1-9]|1[0-2])$/.test(cmd.month) ||
      cmd.month >= now.slice(0, 7) ||
      !cmd.id ||
      s.statements.some((x) => x.id === cmd.id)
    )
      throw new Error("Choose a completed month (YYYY-MM).");
    s.statements.push({
      id: cmd.id,
      month: cmd.month,
      revision: s.statements.filter((x) => x.month === cmd.month).length + 1,
      issued: now,
      author: self.id,
      participants: d.members.filter((m) => !m.left_at).map((m) => m.id),
      votes: [],
      snapshot: reviewSnapshot(d, cmd.month),
    });
  } else if (cmd.type === "cancel") {
    const p = s.proposals.find((p) => p.id === cmd.id);
    if (!p || p.author !== self.id || p.status === "cancelled")
      throw new Error("Only the proposer can cancel this proposal.");
    p.status = "cancelled";
  } else {
    if (
      !["approve", "changes"].includes(cmd.decision) ||
      cmd.note.length > 500 ||
      (cmd.decision === "changes" && !cmd.note.trim())
    )
      throw new Error("Explain the requested change (up to 500 characters).");
    const target =
      cmd.type === "proposal_vote"
        ? s.proposals.find((p) => p.id === cmd.id)
        : s.statements.find((p) => p.id === cmd.id);
    if (
      !target ||
      !target.participants.includes(self.id) ||
      ("status" in target && target.status === "cancelled")
    )
      throw new Error("This review is unavailable to you.");
    if (cmd.type === "statement_vote") {
      const st = target as Statement;
      if (
        s.statements.some(
          (x) => x.month === st.month && x.revision > st.revision,
        ) ||
        statementChanged(st, d)
      )
        throw new Error(
          "Statement changed or was superseded. Issue a new revision before approving.",
        );
    }
    target.votes = target.votes
      .filter((v) => v.member !== self.id)
      .concat({
        member: self.id,
        decision: cmd.decision,
        note: cmd.note.trim(),
        at: now,
      });
    if ("status" in target)
      target.status = target.votes.some((v) => v.decision === "changes")
        ? "changes"
        : target.participants.every((id) =>
              target.votes.some(
                (v) => v.member === id && v.decision === "approve",
              ),
            )
          ? "approved"
          : "pending";
  }
  s.version++;
  return s;
}
