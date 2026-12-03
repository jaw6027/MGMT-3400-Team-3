import React, { useState } from "react";
import { View } from "react-native";
import { useStore } from "./store";
import { Button, Field, Title, Txt, s, C } from "./ui";
import { equalSplit, money, parseMoney, today } from "./core";
import { uid, loadData } from "./backend";
import { browserPreviewEnabled } from "./browserPreview";
import { downloadStatement } from "./downloadStatement";
import {
  ReviewCommand,
  statementChanged,
  statementStatus,
  statementTotals,
  ReviewVote,
} from "./monthEnd";
export function MonthEndReview() {
  const st = useStore(),
    review = st.monthReview,
    self = st.members.find((m) => m.user_id === st.user?.id);
  const [open, setOpen] = useState(false),
    [name, setName] = useState(""),
    [amount, setAmount] = useState(""),
    [date, setDate] = useState(today()),
    [note, setNote] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const last = new Date();
  last.setDate(1);
  last.setMonth(last.getMonth() - 1);
  const [month, setMonth] = useState(
    `${last.getFullYear()}-${String(last.getMonth() + 1).padStart(2, "0")}`,
  );
  const fmt = (n: number) => money(n, st.household?.currency),
    who = (id: string) =>
      st.members.find((m) => m.id === id)?.name || "Former roommate";
  const act = async (cmd: ReviewCommand) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await st.reviewAction(cmd, review.version);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const exportPdf = async (id: string) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      // Refresh shared reviews before export so another roommate's decision or
      // a newer revision is reflected in the downloaded status.
      const current = st.demo && !browserPreviewEnabled ? st : await loadData();
      if (!current.household || current.household.id !== st.household?.id)
        throw new Error("Your household changed. Refresh before downloading.");
      const latest = current.monthReview;
      const statement = latest?.statements.find((x) => x.id === id);
      if (!statement)
        throw new Error("Statement unavailable. Refresh and try again.");
      await downloadStatement({
        statement,
        householdName: current.household.name,
        currency: current.household.currency,
        changed: statementChanged(statement, current),
        superseded: latest!.statements.some(
          (x) => x.month === statement.month && x.revision > statement.revision,
        ),
        exportedAt: new Date().toISOString(),
      });
    } catch (e: any) {
      setError(`Could not download PDF. ${e.message}`);
    } finally {
      setBusy(false);
    }
  };
  const votes = (list: ReviewVote[], people: string[]) =>
    people.map((id) => (
      <Txt key={id}>
        {who(id)}:{" "}
        {list.find((v) => v.member === id)?.decision === "approve"
          ? "Approved"
          : list.find((v) => v.member === id)?.decision === "changes"
            ? "Changes requested"
            : "Awaiting review"}
        {list.find((v) => v.member === id)?.note
          ? ` — ${list.find((v) => v.member === id)!.note}`
          : ""}
        {list.find((v) => v.member === id)?.at
          ? ` · ${new Date(list.find((v) => v.member === id)!.at).toLocaleString()}`
          : ""}
      </Txt>
    ));
  return (
    <View style={[s.card, { gap: 14 }]}>
      <Title style={{ fontSize: 24 }}>
        Month-end review & expense approvals
      </Title>
      <Txt>
        Expense approval means agreement to a proposed cost. Statement approval
        means agreement with a month-end record. Neither sends money nor
        confirms a payment was received.
      </Txt>
      <Button
        secondary
        label={open ? "Close month-end review" : "Open month-end review"}
        onPress={() => setOpen(!open)}
      />
      {open && (
        <>
          {!st.monthReviewAvailable ? (
            <Txt accessibilityRole="alert">
              Month-end review needs the latest database migration. Your
              existing expenses and payments are still available.
            </Txt>
          ) : (
            <>
              <Txt>
                For cash, Venmo or Zelle receipt confirmation, use Cash &
                outside payment confirmations below. Only the receiving roommate
                confirms receipt; only confirmed records affect balances.
              </Txt>
              <Title style={{ fontSize: 21 }}>
                Proposed expenses — agree before spending
              </Title>
              <Txt>
                Optional proposals are separate from recorded purchases. Every
                current roommate reviews the fixed total, date and equal split.
                Even after approval, record the actual purchase and receipt
                separately in Purchases. Approval never adds a debt or marks an
                expense paid.
              </Txt>
              <Field
                label="Proposed expense name"
                value={name}
                onChangeText={setName}
                maxLength={120}
              />
              <Field
                label="Proposed expense total"
                value={amount}
                onChangeText={setAmount}
                keyboardType="decimal-pad"
                placeholder="30.00"
              />
              <Field
                label="Proposed expense date"
                value={date}
                onChangeText={setDate}
                placeholder="YYYY-MM-DD"
              />
              <Button
                label="Submit expense for approval"
                disabled={busy}
                onPress={() => {
                  try {
                    void act({
                      type: "propose",
                      id: uid(),
                      name,
                      cents: parseMoney(amount),
                      date,
                    });
                  } catch (e: any) {
                    setError(e.message);
                  }
                }}
              />
              <Field
                label="Review note (required when requesting changes)"
                value={note}
                onChangeText={setNote}
                maxLength={500}
              />
              {review.proposals
                .slice()
                .reverse()
                .map((p) => (
                  <View
                    key={p.id}
                    style={{
                      gap: 10,
                      borderTopWidth: 1,
                      borderColor: C.line,
                      paddingTop: 12,
                    }}
                  >
                    <Txt style={{ fontFamily: "DMBold" }}>
                      {p.name} · {fmt(p.cents)} · {p.date}
                    </Txt>
                    <Txt>
                      Proposed by {who(p.author)} ·{" "}
                      {p.status === "approved"
                        ? "Expense approved — not a payment or recorded purchase"
                        : p.status === "changes"
                          ? "Expense changes requested"
                          : p.status === "cancelled"
                            ? "Proposal cancelled"
                            : "Awaiting expense approval"}
                    </Txt>
                    {equalSplit(p.cents, p.participants).map((x) => (
                      <Txt key={x.member_id}>
                        Proposed share for {who(x.member_id)}: {fmt(x.cents)}
                      </Txt>
                    ))}
                    {votes(p.votes, p.participants)}
                    {p.status !== "cancelled" &&
                      p.participants.includes(self?.id || "") && (
                        <>
                          <Button
                            secondary
                            label={`Approve proposed expense ${p.name}`}
                            disabled={busy}
                            onPress={() =>
                              void act({
                                type: "proposal_vote",
                                id: p.id,
                                decision: "approve",
                                note,
                              })
                            }
                          />
                          <Button
                            secondary
                            label={`Request changes to expense ${p.name}`}
                            disabled={busy}
                            onPress={() =>
                              void act({
                                type: "proposal_vote",
                                id: p.id,
                                decision: "changes",
                                note,
                              })
                            }
                          />
                        </>
                      )}
                    {p.author === self?.id && p.status !== "cancelled" && (
                      <Button
                        secondary
                        label={`Cancel proposal ${p.name}`}
                        disabled={busy}
                        onPress={() => void act({ type: "cancel", id: p.id })}
                      />
                    )}
                  </View>
                ))}
              <Title style={{ fontSize: 21 }}>Month-end statements</Title>
              <Txt>
                Choose a completed calendar month. Issue a snapshot for all
                current roommates to review. Opening and closing balances carry
                forward recorded history; positive means owed to the roommate,
                negative means they owe. Unconfirmed payments, proposed costs,
                scheduled dues and card fees are excluded. Statements do not
                lock or settle the ledger.
              </Txt>
              <Field
                label="Statement month (YYYY-MM)"
                value={month}
                onChangeText={setMonth}
                placeholder="2026-11"
              />
              <Button
                label="Issue month-end statement"
                disabled={busy}
                onPress={() => void act({ type: "issue", id: uid(), month })}
              />
              {review.statements
                .slice()
                .reverse()
                .map((x) => {
                  const t = statementTotals(x),
                    changed = statementChanged(x, st),
                    superseded = review.statements.some(
                      (y) => y.month === x.month && y.revision > x.revision,
                    );
                  return (
                    <View
                      key={x.id}
                      style={{
                        gap: 10,
                        borderTopWidth: 1,
                        borderColor: C.line,
                        paddingTop: 12,
                      }}
                    >
                      <Txt style={{ fontFamily: "DMBold" }}>
                        Statement {x.month} · Revision {x.revision}
                      </Txt>
                      <Txt>
                        Issued by {who(x.author)} ·{" "}
                        {new Date(x.issued).toLocaleString()}
                      </Txt>
                      <Txt>
                        {superseded
                          ? "Superseded — review the latest revision"
                          : changed
                            ? "Ledger changed — issue a new revision; previous approvals do not cover these changes"
                            : statementStatus(x)}
                      </Txt>
                      <Button
                        secondary
                        label={`Download statement PDF ${x.month} revision ${x.revision}`}
                        disabled={busy}
                        onPress={() => void exportPdf(x.id)}
                      />
                      <Txt>
                        Monthly expenses: {fmt(t.spent)} · Confirmed/recorded
                        repayments: {fmt(t.paid)}
                      </Txt>
                      {x.snapshot.members.map((m) => (
                        <Txt key={m.id}>
                          {m.name} · Opening {fmt(t.opening[m.id] || 0)} ·
                          Closing {fmt(t.closing[m.id] || 0)}
                        </Txt>
                      ))}
                      <Txt style={{ fontFamily: "DMBold" }}>Expense detail</Txt>
                      {!t.monthly.length && (
                        <Txt>No recorded expenses this month.</Txt>
                      )}
                      {t.monthly.map((e) => (
                        <View key={e.id}>
                          <Txt>
                            {e.date} · {e.name} · {fmt(e.cents)} · Paid by{" "}
                            {x.snapshot.members.find((m) => m.id === e.paid_by)
                              ?.name || "Former roommate"}
                          </Txt>
                          {e.shares.map((a) => (
                            <Txt key={a.member_id}>
                              {x.snapshot.members.find(
                                (m) => m.id === a.member_id,
                              )?.name || "Former roommate"}{" "}
                              share: {fmt(a.cents)}
                            </Txt>
                          ))}
                        </View>
                      ))}
                      <Txt style={{ fontFamily: "DMBold" }}>
                        Recorded repayment detail
                      </Txt>
                      {!t.payments.length && (
                        <Txt>No recorded repayments this month.</Txt>
                      )}
                      {t.payments.map((r) => (
                        <Txt key={r.id}>
                          {r.date} ·{" "}
                          {
                            x.snapshot.members.find((m) => m.id === r.from_id)
                              ?.name
                          }{" "}
                          to{" "}
                          {
                            x.snapshot.members.find((m) => m.id === r.to_id)
                              ?.name
                          }{" "}
                          · {fmt(r.cents)} · {r.method || "other"}
                        </Txt>
                      ))}
                      {votes(x.votes, x.participants)}
                      {!changed &&
                        !superseded &&
                        x.participants.includes(self?.id || "") && (
                          <>
                            <Button
                              secondary
                              label={`Approve statement ${x.month} revision ${x.revision}`}
                              disabled={busy}
                              onPress={() =>
                                void act({
                                  type: "statement_vote",
                                  id: x.id,
                                  decision: "approve",
                                  note,
                                })
                              }
                            />
                            <Button
                              secondary
                              label={`Request changes to statement ${x.month} revision ${x.revision}`}
                              disabled={busy}
                              onPress={() =>
                                void act({
                                  type: "statement_vote",
                                  id: x.id,
                                  decision: "changes",
                                  note,
                                })
                              }
                            />
                          </>
                        )}
                    </View>
                  );
                })}
            </>
          )}
          {!!error && (
            <Txt accessibilityRole="alert" style={{ color: C.red }}>
              {error}
            </Txt>
          )}
        </>
      )}
    </View>
  );
}
