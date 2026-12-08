import React, { useState } from "react";
import { View } from "react-native";
import { money, today } from "./core";
import {
  previousMonth,
  spendingBreakdown,
  compareSpending,
  recommendedLimits,
} from "./spending";
import { useStore } from "./store";
import { Button, C, Field, Title, Txt, s } from "./ui";

const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/;
const names = new Intl.DateTimeFormat(undefined, {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const monthName = (month: string) =>
  names.format(new Date(month + "-01T00:00:00Z"));

export function SpendingInsights() {
  const { expenses, household } = useStore();
  const current = today().slice(0, 7);
  const [first, setFirst] = useState(current);
  const [second, setSecond] = useState(previousMonth(current));
  const [months, setMonths] = useState([current, previousMonth(current)]);
  const [error, setError] = useState("");
  const fmt = (cents: number) => money(cents, household?.currency);
  const [a, b] = months;
  const report = compareSpending(expenses, a, b);
  const used = new Map(
    spendingBreakdown(expenses, current).rows.map((row) => [
      row.category,
      row.cents,
    ]),
  );
  const limits = recommendedLimits(expenses, current);
  const delta = report.first.total - report.second.total;
  return (
    <View style={{ gap: 16 }}>
      <View style={[s.card, { gap: 12 }]}>
        <Title style={{ fontSize: 24 }}>Compare months</Title>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
          <View style={{ flexGrow: 1, flexBasis: 145 }}>
            <Field
              label="Month to review"
              value={first}
              onChangeText={setFirst}
              placeholder="YYYY-MM"
              maxLength={7}
            />
          </View>
          <View style={{ flexGrow: 1, flexBasis: 145 }}>
            <Field
              label="Compare with"
              value={second}
              onChangeText={setSecond}
              placeholder="YYYY-MM"
              maxLength={7}
            />
          </View>
        </View>
        <Button
          secondary
          label="Compare spending"
          onPress={() => {
            const left = first.trim(),
              right = second.trim();
            if (
              !monthPattern.test(left) ||
              !monthPattern.test(right) ||
              left === right ||
              left > current ||
              right > current
            ) {
              setError(
                "Enter two different months in YYYY-MM format, up to the current month.",
              );
              return;
            }
            setError("");
            setMonths([left, right]);
          }}
        />
        {!!error && (
          <Txt accessibilityRole="alert" style={{ color: C.red }}>
            {error}
          </Txt>
        )}
        <Txt style={{ fontFamily: "DMBold" }}>
          {delta === 0
            ? "Same total spending"
            : `${fmt(Math.abs(delta))} ${delta > 0 ? "more" : "less"} in ${monthName(a)}`}
        </Txt>
        {[report.first, report.second].map((period, index) => {
          const month = months[index];
          const top = period.rows.filter(
            (row) => row.cents > 0 && row.cents === period.rows[0]?.cents,
          );
          return (
            <View key={month} style={{ gap: 4 }}>
              <Txt style={{ fontFamily: "DMBold" }}>
                {monthName(month)}
                {month === current ? " to date" : ""} · {fmt(period.total)}
              </Txt>
              <Txt style={s.muted}>
                {top.length
                  ? `Top spending: ${top.map((row) => row.category).join(", ")} · ${fmt(top[0].cents)}${top.length > 1 ? " each" : ""}`
                  : "No recorded spending"}
              </Txt>
            </View>
          );
        })}
        {report.rows.map((row) => (
          <View
            key={row.category}
            style={{ borderTopWidth: 1, borderColor: C.line, paddingTop: 8 }}
          >
            <Txt style={{ fontFamily: "DMBold" }}>{row.category}</Txt>
            <Txt>
              {monthName(a)} {fmt(row.first)} · {monthName(b)} {fmt(row.second)}
            </Txt>
          </View>
        ))}
      </View>
      <View style={[s.card, { gap: 10 }]}>
        <Title style={{ fontSize: 24 }}>Recommended spending limits</Title>
        <Txt style={s.muted}>
          Suggested monthly limits for groceries, dining, household purchases,
          and subscriptions. Each uses the last three completed months with
          recorded household spending, averaged across those months and rounded
          up to the next 5 {household?.currency || "USD"}.
        </Txt>
        {!limits.length && (
          <Txt>
            Record spending in one of these categories in a completed month to
            see a suggestion.
          </Txt>
        )}
        {limits.map(({ category, cents }) => {
          const spent = used.get(category) || 0;
          return (
            <View
              key={category}
              style={{ borderTopWidth: 1, borderColor: C.line, paddingTop: 8 }}
            >
              <Txt style={{ fontFamily: "DMBold" }}>
                {category} · {fmt(cents)} suggested
              </Txt>
              <Txt style={spent > cents ? { color: C.red } : s.muted}>
                {fmt(spent)} spent this month · {fmt(Math.abs(cents - spent))}{" "}
                {spent > cents ? "over limit" : "remaining"}
              </Txt>
            </View>
          );
        })}
      </View>
    </View>
  );
}
