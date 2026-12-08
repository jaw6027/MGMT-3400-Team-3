import type { Member, Repayment } from "./core";

export type PaymentDispute = {
  id: string;
  household_id: string;
  repayment_id: string;
  opened_by: string;
  reason: string;
  opened_at: string;
  closed_at: string | null;
};
export type DisputeCommand =
  | { type: "open"; id: string; repayment_id: string; reason: string }
  | { type: "close"; id: string };

export function applyPaymentDispute(
  disputes: PaymentDispute[],
  repayment: Repayment,
  actor: Member,
  command: DisputeCommand,
  time = new Date().toISOString(),
) {
  if (actor.left_at || ![repayment.from_id, repayment.to_id].includes(actor.id))
    throw new Error("Only the sender or recipient can dispute this payment.");

  const existing = disputes.find((dispute) => dispute.id === command.id);
  if (command.type === "close") {
    if (!existing || existing.opened_by !== actor.id)
      throw new Error("Only the person who opened this dispute can close it.");
    return disputes.map((dispute) =>
      dispute.id === existing.id
        ? { ...dispute, closed_at: dispute.closed_at || time }
        : dispute,
    );
  }
  const reason = command.reason.trim();
  if (!reason || reason.length > 500)
    throw new Error("Enter a reason of 1 to 500 characters.");
  if (existing) {
    if (
      existing.repayment_id === repayment.id &&
      existing.opened_by === actor.id &&
      existing.reason === reason
    )
      return disputes;
    throw new Error("Dispute reference already used.");
  }
  if (
    disputes.some(
      (dispute) => dispute.repayment_id === repayment.id && !dispute.closed_at,
    )
  )
    throw new Error("There is already an open dispute for this payment.");
  return [
    ...disputes,
    {
      id: command.id,
      household_id: repayment.household_id,
      repayment_id: repayment.id,
      opened_by: actor.id,
      reason,
      opened_at: time,
      closed_at: null,
    },
  ];
}
