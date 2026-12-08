import { expect, it } from "vitest";
import { applyPaymentDispute } from "./paymentDisputes";

it("allows only payment participants to open a dispute and only its author to close it", () => {
  const sender = { id: "sender", user_id: "sender-user", name: "Sender" };
  const recipient = {
    id: "recipient",
    user_id: "recipient-user",
    name: "Recipient",
  };
  const payment = {
    id: "payment",
    household_id: "house",
    from_id: sender.id,
    to_id: recipient.id,
    cents: 199,
    date: "2026-12-02",
  };
  const open = {
    type: "open",
    id: "dispute",
    repayment_id: payment.id,
    reason: "  Wrong amount  ",
  } as const;
  const close = { type: "close", id: open.id } as const;
  expect(() =>
    applyPaymentDispute([], payment, { ...sender, id: "other" }, open),
  ).toThrow(/sender or recipient/);
  const disputes = applyPaymentDispute([], payment, sender, open);
  expect(disputes[0]).toMatchObject({
    reason: "Wrong amount",
    closed_at: null,
  });
  expect(applyPaymentDispute(disputes, payment, sender, open)).toBe(disputes);
  expect(() =>
    applyPaymentDispute(disputes, payment, recipient, {
      ...open,
      id: "second",
    }),
  ).toThrow(/already an open dispute/);
  expect(() =>
    applyPaymentDispute(disputes, payment, recipient, close),
  ).toThrow(/who opened/);
  expect(
    applyPaymentDispute(disputes, payment, sender, close)[0].closed_at,
  ).toBeTruthy();
  expect(payment.cents).toBe(199);
});
