import type { Data } from "./core";
import { balances } from "./core";
import {
  activeChoreRoster,
  choreCompletionMembers,
  isOneTimeChoreComplete,
} from "./chores";
import { statementStatus } from "./monthEnd";
import type { Due, PaymentRequest } from "./payments";

export type PaymentActivity = {
  orders: {
    id: string;
    from: string;
    to: string;
    cents: number;
    fee?: number | null;
    method?: string;
    status: string;
    created: string;
    completed?: string | null;
    request?: string | null;
  }[];
  requests: (Omit<PaymentRequest, "expenseId"> & {
    expenseId?: string | null;
  })[];
  dues: Omit<Due, "method" | "consent">[];
};
type Cell = string | number | boolean | null | undefined;
export type ActivityTable = { name: string; columns: string[]; rows: Cell[][] };

export function activityTables(
  data: Data,
  activity: PaymentActivity,
  timestamp: string,
): ActivityTable[] {
  const currency = data.household?.currency || "USD";
  const amount = (cents?: number | null) =>
    cents == null ? null : cents / 100;
  const name = (id?: string | null) =>
    id === "app"
      ? "SplitCart"
      : id
        ? data.members.find((m) => m.id === id || m.user_id === id)?.name ||
          "Former roommate"
        : "";
  const expenses = [...data.expenses].sort(
    (a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id),
  );
  const repayments = [...data.repayments].sort(
    (a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id),
  );
  const totals = balances(data.members, expenses, repayments);
  const records = new Set(repayments.map((r) => r.id));
  const readme = [
    ["Household", data.household?.name],
    ["Currency", currency],
    ["Exported at (UTC)", timestamp],
    [
      "Recorded expenses",
      amount(expenses.reduce((sum, e) => sum + e.cents, 0)),
    ],
    [
      "Recorded repayments",
      amount(repayments.reduce((sum, r) => sum + r.cents, 0)),
    ],
    [
      "Reading payment records",
      "The repayment ledger shows amounts credited to balances. Related attempts or confirmations can appear on separate sheets. Use the ledger for repayment totals.",
    ],
    [
      "Access",
      "Payment attempts, requests, disputes, and schedules follow your account access.",
    ],
    [
      "Scope",
      "This report includes available saved household records. Receipt attachments and removed records are outside this export.",
    ],
    ...(data.paymentDisputesAvailable === false
      ? [["Disputes", "Dispute history was unavailable at export."]]
      : []),
    ...(data.monthReviewAvailable === false
      ? [["Statement reviews", "Statement history was unavailable at export."]]
      : []),
    ...(data.subscriptionsAvailable === false
      ? [["Subscriptions", "Subscription history was unavailable at export."]]
      : []),
  ];
  const moneyColumn = (label: string) => `${label} (${currency})`;
  return [
    { name: "Summary", columns: ["Field", "Value"], rows: readme },
    {
      name: "Members and balances",
      columns: ["Member ID", "Name", "Joined", "Left", moneyColumn("Balance")],
      rows: data.members.map((m) => [
        m.id,
        m.name,
        m.joined_at,
        m.left_at,
        amount(totals[m.id]),
      ]),
    },
    {
      name: "Expenses",
      columns: [
        "ID",
        "Date",
        "Name",
        "Category",
        "Store",
        "Paid by",
        moneyColumn("Amount"),
        "Notes",
        "Recorded at",
        "Receipt",
        moneyColumn("Tax"),
        moneyColumn("Tip"),
        moneyColumn("Discount"),
        moneyColumn("Cashback expected"),
        moneyColumn("Cashback received"),
      ],
      rows: expenses.map((e) => [
        e.id,
        e.date,
        e.name,
        e.category,
        e.store,
        name(e.paid_by),
        amount(e.cents),
        e.notes,
        e.created_at,
        e.receipt || e.receipt_document ? "Attached" : "",
        amount(e.receipt_details?.taxCents),
        amount(e.receipt_details?.tipCents),
        amount(e.receipt_details?.discountCents),
        amount(e.receipt_details?.cashbackExpectedCents),
        amount(e.receipt_details?.cashbackReceivedCents),
      ]),
    },
    {
      name: "Expense shares",
      columns: ["Expense ID", "Expense", "Roommate", moneyColumn("Share")],
      rows: expenses.flatMap((e) =>
        e.shares.map((s) => [e.id, e.name, name(s.member_id), amount(s.cents)]),
      ),
    },
    {
      name: "Receipt items",
      columns: [
        "Expense ID",
        "Item",
        "Category",
        moneyColumn("Item amount"),
        "Shared by",
      ],
      rows: expenses.flatMap((e) =>
        (e.receipt_details?.items || []).map((i) => [
          e.id,
          i.name,
          i.category || e.category,
          amount(i.cents),
          i.members.map(name).join(", "),
        ]),
      ),
    },
    {
      name: "Recorded repayments",
      columns: [
        "ID",
        "Date",
        "From",
        "To",
        moneyColumn("Amount"),
        "Method",
        "Recorded by",
      ],
      rows: repayments.map((r) => [
        r.id,
        r.date,
        name(r.from_id),
        name(r.to_id),
        amount(r.cents),
        r.method || "other",
        name(r.recorded_by),
      ]),
    },
    {
      name: "Outside payments",
      columns: [
        "ID",
        "Payment date",
        "From",
        "To",
        moneyColumn("Amount"),
        "Method",
        "Status",
        "Proposed at",
        "Resolved at",
        "Credited to ledger",
      ],
      rows: (data.cashPayments || []).map((p) => [
        p.id,
        p.date,
        name(p.from_id),
        name(p.to_id),
        amount(p.cents),
        p.channel || p.method || "cash",
        p.status,
        p.created_at,
        p.resolved_at,
        records.has(p.id),
      ]),
    },
    {
      name: "Bank and card activity",
      columns: [
        "ID",
        "Created",
        "Completed",
        "From",
        "To",
        moneyColumn("Amount"),
        moneyColumn("Fee"),
        "Method",
        "Status",
        "Request ID",
        "Credited to ledger",
      ],
      rows: activity.orders.map((p) => [
        p.id,
        p.created,
        p.completed,
        name(p.from),
        name(p.to),
        amount(p.cents),
        amount(p.fee),
        p.method,
        p.status,
        p.request,
        records.has(p.id),
      ]),
    },
    {
      name: "Payment requests",
      columns: [
        "ID",
        "Date requested",
        "Requested by",
        "Payer",
        moneyColumn("Amount"),
        "Expense ID",
        "Canceled",
        "Note",
      ],
      rows: activity.requests.map((r) => [
        r.id,
        r.created_at,
        name(r.requester),
        name(r.payer),
        amount(r.cents),
        r.expenseId,
        r.canceled,
        r.note,
      ]),
    },
    {
      name: "Scheduled payments",
      columns: [
        "ID",
        "Label",
        "Category",
        "Recipient",
        moneyColumn("Amount"),
        "Day of month",
        "Automatic",
        "Paused",
        "Created",
      ],
      rows: activity.dues.map((d) => [
        d.id,
        d.label,
        d.category,
        name(d.recipient),
        amount(d.cents),
        d.day,
        d.automatic,
        d.paused ?? false,
        d.created_at,
      ]),
    },
    {
      name: "Payment disputes",
      columns: [
        "ID",
        "Repayment ID",
        "Opened by",
        "Opened",
        "Closed",
        "Status",
        "Reason",
      ],
      rows: (data.paymentDisputes || []).map((d) => [
        d.id,
        d.repayment_id,
        name(d.opened_by),
        d.opened_at,
        d.closed_at,
        d.closed_at ? "closed" : "open",
        d.reason,
      ]),
    },
    {
      name: "Expense proposals",
      columns: [
        "ID",
        "Date",
        "Name",
        "Proposed by",
        moneyColumn("Amount"),
        "Status",
        "Reviewers",
      ],
      rows: (data.monthReview?.proposals || []).map((p) => [
        p.id,
        p.date,
        p.name,
        name(p.author),
        amount(p.cents),
        p.status,
        p.participants.map(name).join(", "),
      ]),
    },
    {
      name: "Month-end statements",
      columns: [
        "ID",
        "Month",
        "Revision",
        "Issued",
        "Issued by",
        "Status",
        "Reviewers",
      ],
      rows: (data.monthReview?.statements || []).map((s) => [
        s.id,
        s.month,
        s.revision,
        s.issued,
        name(s.author),
        statementStatus(s),
        s.participants.map(name).join(", "),
      ]),
    },
    {
      name: "Reviews",
      columns: [
        "Record type",
        "Record ID",
        "Reviewer",
        "Date",
        "Decision",
        "Note",
      ],
      rows: [
        ...(data.monthReview?.proposals || []).flatMap((p) =>
          p.votes.map((v) => [
            "Proposal",
            p.id,
            name(v.member),
            v.at,
            v.decision,
            v.note,
          ]),
        ),
        ...(data.monthReview?.statements || []).flatMap((s) =>
          s.votes.map((v) => [
            "Statement",
            s.id,
            name(v.member),
            v.at,
            v.decision,
            v.note,
          ]),
        ),
      ],
    },
    {
      name: "Subscription charges",
      columns: ["ID", "Date", "Plan", "Amount (USD)", "Status"],
      rows: (data.subscription?.charges || []).map((c) => [
        c.id,
        c.at,
        c.plan,
        amount(c.cents),
        c.status,
      ]),
    },
    {
      name: "Shopping list",
      columns: ["ID", "Name", "Category", "Assigned to", "Expense ID", "Added"],
      rows: (data.shoppingItems || []).map((i) => [
        i.id,
        i.name,
        i.category,
        name(i.assigned_to),
        i.expense_id,
        i.created_at,
      ]),
    },
    {
      name: "Chores",
      columns: [
        "ID",
        "Name",
        "Frequency",
        "Assignment",
        "Assigned to",
        "Next due",
        "Archived",
      ],
      rows: (data.chores || []).map((c) => [
        c.id,
        c.name,
        c.frequency,
        c.assignment_mode,
        c.assignment_mode === "together"
          ? activeChoreRoster(c, data.members).map(name).join(", ")
          : name(c.assigned_to),
        isOneTimeChoreComplete(c, data.choreCompletions || [])
          ? null
          : c.next_due_date,
        c.archived,
      ]),
    },
    {
      name: "Chore history",
      columns: [
        "ID",
        "Chore",
        "Completed by",
        "Completed on",
        "Scheduled for",
        "Recorded by",
        "Voided at",
      ],
      rows: (data.choreCompletions || []).map((c) => [
        c.id,
        c.chore_name,
        choreCompletionMembers(c).map(name).join(", "),
        c.completed_on,
        c.scheduled_for,
        name(c.recorded_by),
        c.voided_at,
      ]),
    },
    {
      name: "Grocery history",
      columns: [
        "ID",
        "Event",
        "Date",
        "Actor",
        "Other roommate",
        "Item ID",
        "Expense ID",
      ],
      rows: (data.grocery?.history || []).map((g) => [
        g.id,
        g.kind,
        g.date,
        name(g.actor),
        name(g.target),
        g.item,
        g.expenseId,
      ]),
    },
  ];
}
