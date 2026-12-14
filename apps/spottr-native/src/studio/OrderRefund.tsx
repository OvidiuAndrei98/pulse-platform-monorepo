import { View, Pressable, TextInput, StyleSheet } from "react-native";
import { Text } from "../ui/Text";
import { accountApi } from "../auth/AuthProvider";
import { usePreferences } from "../usePreferences";
import { flowColors } from "./flowTheme";
import { useState, useRef } from "react";
import {
  refundDecision,
  refundCopy,
  refundLines,
  validOrderId,
  emptyRefundDraft,
  type RefundQuote,
} from "@packages/app-core/studio/finance";

export function OrderRefund({ id, admin = false, onSubmitted }: { id: string; admin?: boolean; onSubmitted?(): void }) {
  const ro = usePreferences().language.startsWith("ro");
  const t = refundCopy(ro);
  const [quote, show] = useState<RefundQuote>();
  const [draft, set] = useState(emptyRefundDraft);
  const [busy, working] = useState(false);
  const [message, notify] = useState("");
  const lock = useRef(false);
  const decision = refundDecision(quote, draft, admin);
  const update = (patch: Partial<typeof draft>) => set((prev) => ({ ...prev, confirmed: false, ...patch }));
  async function run(submit = false) {
    if (lock.current || !validOrderId(id) || (submit && (!decision || quote?.orderId !== id))) return;
    lock.current = true;
    working(true);
    notify("");
    try {
      const body = submit ? decision : null;
      const path = admin ? "/admin/refunds/" + id + "/cost" : "/dashboard/finance/orders/" + id + "/refund";
      const result = await accountApi<RefundQuote>(path, body ? { method: "POST", body } : {});
      if (result.orderId.toLowerCase() !== id.toLowerCase()) throw new Error();
      show(result);
      if (submit) {
        notify(t.sent);
        onSubmitted?.();
      }
    } catch {
      show(undefined);
      notify(t.unavailable);
    } finally {
      set(emptyRefundDraft);
      working(false);
      lock.current = false;
    }
  }

  const field = (key: "reason" | "cost" | "evidence", label: string) => (
    <View>
      <Text style={s.label}>{label}</Text>
      <TextInput
        style={s.input}
        accessibilityLabel={label}
        value={draft[key]}
        editable={!busy}
        keyboardType={key === "cost" ? "number-pad" : "default"}
        maxLength={key === "reason" ? 320 : 160}
        onChangeText={(value) => update({ [key]: value })}
      />
    </View>
  );
  return (
    <View style={s.box}>
      <Pressable accessibilityRole="button" style={s.button} disabled={busy} onPress={() => void run()}>
        <Text style={s.label}>{admin ? t.admin : t.open}</Text>
      </Pressable>
      {!!message && <Text style={s.label} accessibilityLiveRegion="polite">{message}</Text>}
      {quote &&
        refundLines(quote, ro, admin).map((line, i) => (
          <Text key={i} style={s.detail}>
            {line}
          </Text>
        ))}
      {quote?.eligible && (
        <>
          {admin && (
            <>
              <Text style={s.label}>{t.payer}</Text>
              {(["organizer", "spottr"] as const).map((payer) => (
                <Pressable
                  key={payer}
                  style={s.button}
                  disabled={busy}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: draft.payer === payer }}
                  onPress={() => update({ payer })}
                >
                  <Text style={s.label}>
                    {draft.payer === payer ? "● " : "○ "}
                    {t[payer]}
                  </Text>
                </Pressable>
              ))}
              {field("cost", t.amount)}
              {field("evidence", t.evidence)}
            </>
          )}
          {field("reason", t.reason)}
          <Pressable
            style={s.button}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: draft.confirmed }}
            disabled={busy}
            onPress={() => update({ confirmed: !draft.confirmed })}
          >
            <Text style={s.label}>
              {draft.confirmed ? "☑ " : "☐ "}
              {admin ? t.checked : t.confirm}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={busy || !decision}
            style={[
              s.button,
              { backgroundColor: flowColors.pink, opacity: busy || !decision?.confirmed ? 0.4 : 1 },
            ]}
            onPress={() => void run(true)}
          >
            <Text style={{ color: "#fff", fontWeight: "700" }}>
              {admin ? t.save : quote.resume ? t.resume : t.submit}
            </Text>
          </Pressable>
        </>
      )}
    </View>
  );
}

export function RefundLookup() {
  const [id, change] = useState("");
  const label = refundCopy(usePreferences().language.startsWith("ro")).order;
  return (
    <View style={s.box}>
      <TextInput
        style={s.input}
        accessibilityLabel={label}
        placeholder={label}
        placeholderTextColor={flowColors.muted}
        value={id}
        onChangeText={(value) => change(value.trim().toLowerCase())}
      />
      {validOrderId(id) && <OrderRefund key={id} id={id} admin />}
    </View>
  );
}
const s = StyleSheet.create({
  box: { gap: 10, marginVertical: 10 },
  label: { color: flowColors.ink, fontSize: 14, fontWeight: "600" },
  detail: { color: flowColors.muted, fontSize: 14 },
  button: {
    padding: 12,
    borderRadius: 24,
    borderColor: "#ffffff26",
    borderWidth: 1,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  input: {
    padding: 12,
    minHeight: 44,
    color: "#fff",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#ffffff30",
  },
});
