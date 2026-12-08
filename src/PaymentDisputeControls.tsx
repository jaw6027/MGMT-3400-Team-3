import React, { useRef, useState } from "react";
import { View } from "react-native";
import { uid } from "./backend";
import type { Repayment } from "./core";
import type { DisputeCommand } from "./paymentDisputes";
import { useStore } from "./store";
import { Button, C, Field, Txt, s } from "./ui";

export function PaymentDisputeControls({
  repayment,
}: {
  repayment: Repayment;
}) {
  const st = useStore();
  const [editing, setEditing] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const operation = useRef(false);
  const reference = useRef<{ reason: string; id: string } | null>(null);
  const self = st.members.find((m) => m.user_id === st.user?.id && !m.left_at);
  if (!self || ![repayment.from_id, repayment.to_id].includes(self.id))
    return null;
  if (st.paymentDisputesAvailable === false)
    return (
      <Txt style={s.muted}>
        Payment disputes are unavailable. Refresh to try again.
      </Txt>
    );

  const disputes = (st.paymentDisputes || [])
    .filter((d) => d.repayment_id === repayment.id)
    .sort((a, b) => b.opened_at.localeCompare(a.opened_at));
  const open = disputes.find((d) => !d.closed_at);
  const submit = async (command: DisputeCommand) => {
    if (operation.current) return;
    operation.current = true;
    setBusy(true);
    setError("");
    try {
      await st.disputePayment(command);
      setEditing(false);
      setReason("");
      reference.current = null;
    } catch (e) {
      setError((e as Error).message || "The dispute could not be saved.");
    } finally {
      operation.current = false;
      setBusy(false);
    }
  };
  return (
    <View style={{ gap: 8 }}>
      {disputes.map((d) => (
        <View key={d.id} style={{ gap: 3 }}>
          <Txt
            style={{
              fontFamily: "DMBold",
              color: d.closed_at ? C.green : C.red,
            }}
          >
            {d.closed_at ? "Dispute closed" : "Payment disputed"} ·{" "}
            {d.opened_at.slice(0, 10)}
          </Txt>
          <Txt style={s.muted}>
            Opened by{" "}
            {st.members.find((m) => m.id === d.opened_by)?.name ||
              "Former roommate"}
          </Txt>
          <Txt>{d.reason}</Txt>
        </View>
      ))}
      {open && (
        <Txt style={s.muted}>
          The recorded payment still counts toward balances. Work with your
          roommate to resolve the issue. For a bank or card reversal, contact
          the payment provider.
        </Txt>
      )}
      {open?.opened_by === self.id && (
        <Button
          secondary
          label="Close dispute"
          disabled={busy}
          onPress={() => void submit({ type: "close", id: open.id })}
        />
      )}
      {!open && !editing && (
        <Button
          secondary
          label="Dispute payment"
          onPress={() => setEditing(true)}
        />
      )}
      {!open && editing && (
        <>
          <Txt style={s.muted}>
            The sender and recipient can see the reason. Submitting a dispute
            flags this payment for review.
          </Txt>
          <Field
            label="Reason for disputing this payment"
            value={reason}
            onChangeText={setReason}
            maxLength={500}
            multiline
          />
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <Button
              label="Submit dispute"
              disabled={busy || !reason.trim()}
              onPress={() => {
                const detail = reason.trim();
                if (reference.current?.reason !== detail)
                  reference.current = { id: uid(), reason: detail };
                void submit({
                  type: "open",
                  id: reference.current.id,
                  repayment_id: repayment.id,
                  reason: detail,
                });
              }}
            />
            <Button
              secondary
              label="Cancel"
              disabled={busy}
              onPress={() => {
                setEditing(false);
                setError("");
                setReason("");
                reference.current = null;
              }}
            />
          </View>
        </>
      )}
      {!!error && (
        <Txt accessibilityRole="alert" style={{ color: C.red }}>
          {error}
        </Txt>
      )}
    </View>
  );
}
