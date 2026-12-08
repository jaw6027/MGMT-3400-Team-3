import React, { useRef, useState } from "react";
import { View } from "react-native";
import { client, loadData } from "./backend";
import { activityTables, PaymentActivity } from "./activityExport";
import { buildActivityWorkbook } from "./activityWorkbook";
import { downloadFile } from "./downloadFile";
import { demoRequests, paymentKey } from "./paymentStorage";
import { buildReportPdf } from "./reportPdf";
import { useStore } from "./store";
import { Button, C, Title, Txt, s } from "./ui";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { PaymentState } from "./payments";
import type { Member } from "./core";

async function demoActivity(
  household: string,
  self: Member,
  members: Member[],
): Promise<PaymentActivity> {
  const states = await Promise.all(
    members.map(async (member) => {
      const raw = await AsyncStorage.getItem(
        paymentKey(member.user_id, household),
      );
      return {
        member,
        state: raw ? (JSON.parse(raw) as PaymentState) : undefined,
      };
    }),
  );
  return {
    orders: states.flatMap(({ member, state }) =>
      (state?.payments || [])
        .filter((p) => member.id === self.id || p.recipient === self.id)
        .map((p) => ({
          id: p.id,
          from: member.id,
          to: p.recipient,
          cents: p.cents,
          fee: member.id === self.id ? p.fee : null,
          method: p.funding,
          status: p.status,
          created: p.created_at,
          completed: p.completed_at,
          request: p.requestId,
        })),
    ),
    requests: (await demoRequests(household)).filter((r) =>
      [r.payer, r.requester].includes(self.id),
    ),
    dues: states.find(({ member }) => member.id === self.id)?.state?.dues || [],
  };
}

export function ActivityExport() {
  const st = useStore();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const saving = useRef(false);

  const save = async (format: "pdf" | "xlsx") => {
    if (saving.current || !st.household || !st.user) return;
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      const house = st.household.id;
      const data = st.demo ? st : await loadData();
      const member = data.members.find(
        (m) => m.user_id === st.user?.id && !m.left_at,
      );
      if (data.household?.id !== house || !member)
        throw new Error("The active household changed. Refresh and try again.");

      let activity: PaymentActivity;
      if (st.demo) {
        activity = await demoActivity(house, member, data.members);
      } else {
        const { data: payments, error } = await client().rpc(
          "activity_payment_export",
          { household_id: house },
        );
        if (error)
          throw new Error(
            "Payment history could not be loaded for this export. Refresh and try again.",
          );
        activity = payments;
      }
      const timestamp = new Date().toISOString();
      const filename = `splitcart-activity-${timestamp.slice(0, 10)}.${format}`;
      const tables = activityTables(data, activity, timestamp);

      if (format === "xlsx") {
        await downloadFile(
          buildActivityWorkbook(tables),
          filename,
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "org.openxmlformats.spreadsheetml.sheet",
          "Save household activity workbook",
        );
      } else {
        const bytes = await buildReportPdf({
          title: "SplitCart household activity",
          heading: "SplitCart | Household activity",
          subtitle: timestamp.slice(0, 10),
          footer: "Household activity export",
          exportedAt: timestamp,
          sections: tables.map((t) => ({
            heading: t.name,
            lines: t.rows.length
              ? t.rows.map((row) =>
                  row
                    .flatMap((cell, i) =>
                      cell == null || cell === ""
                        ? []
                        : [
                            `${t.columns[i]}: ${typeof cell === "boolean" ? (cell ? "Yes" : "No") : cell}`,
                          ],
                    )
                    .join(" | "),
                )
              : ["No records."],
          })),
        });
        await downloadFile(
          bytes,
          filename,
          "application/pdf",
          "com.adobe.pdf",
          "Save household activity PDF",
        );
      }
    } catch (e) {
      setError((e as Error).message || "The report could not be downloaded.");
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  return (
    <View style={[s.card, { gap: 12 }]}>
      <Title style={{ fontSize: 24 }}>Export household activity</Title>
      <Txt style={s.muted}>
        Download saved expenses, splits, payments, disputes, reviews, and
        household activity across all dates. Payment details follow your account
        access.
      </Txt>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
        <Button
          secondary
          label="Download activity PDF"
          disabled={busy}
          onPress={() => void save("pdf")}
        />
        <Button
          secondary
          label="Download activity Excel"
          disabled={busy}
          onPress={() => void save("xlsx")}
        />
      </View>
      {!!error && (
        <Txt accessibilityRole="alert" style={{ color: C.red }}>
          {error}
        </Txt>
      )}
    </View>
  );
}
