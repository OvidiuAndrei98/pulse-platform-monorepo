import { View, Pressable, TextInput, StyleSheet } from "react-native";
import { Text } from "../ui/Text";
import { accountApi, useAuth } from "../auth/AuthProvider";
import { usePreferences } from "../usePreferences";
import { flowColors } from "./flowTheme";
import { useState, useRef } from "react";
import {
  refundEntry,
  type RefundAction,
  refundDecision,
  refundControls,
  refundErrorMessage,
  refundCopy,
  refundLines,
  validOrderId,
  emptyRefundDraft,
  type RefundQuote,
} from "@packages/app-core/studio/finance";

export function OrderRefund({ id, admin = false, action, prepareLabel, onSubmitted }: { id: string; prepareLabel?: string; admin?: boolean; action?: RefundAction; onSubmitted?(): void }) {
  const ro = usePreferences().language.startsWith("ro");
  const organizer = useAuth("account").user?.role === "organizer";
  const t = refundCopy(ro);
  const [quote, show] = useState<RefundQuote>();
  const [draft, set] = useState(emptyRefundDraft);
  const [busy, working] = useState(false);
  const [message, notify] = useState("");
  const lock = useRef(false);
  const decision = refundDecision(quote, draft, admin);
  const controls = quote && refundControls(quote, ro);
  const entry = refundEntry(action ?? "details", ro, organizer, quote);
  const prepare = entry.primary && action === "start" ? prepareLabel : undefined;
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
    } catch (error) {
      show(undefined);
      notify(refundErrorMessage(error, ro));
    } finally {
      set(emptyRefundDraft);
      working(false);
      lock.current = false;
    }
  }

  const field = (key: "reason" | "evidence", label: string) => (
    <View>
      <Text style={s.label}>{label}</Text>
      <TextInput
        style={s.input}
        accessibilityLabel={label}
        value={draft[key]}
        editable={!busy}
        maxLength={key === "reason" ? 320 : 160}
        onChangeText={(value) => update({ [key]: value })}
      />
    </View>
  );
  return (
    <View style={s.box}>
      {!entry.preview && <Pressable accessibilityRole="button" testID={entry.primary ? "payment-start-refund" : "payment-refund-details"}
        style={[s.button, entry.primary && { backgroundColor: prepare ? "#24242b" : flowColors.pink }, busy && { opacity: 0.5 }]} disabled={busy} onPress={() => void run()}>
        <Text style={[s.label, entry.primary && { color: "#fff", fontWeight: "700" }]}>{admin ? t.admin : prepare ?? entry.label}</Text>
      </Pressable>}
      {!admin && entry.hint && <Text style={s.detail} accessibilityLiveRegion="polite">{entry.hint}</Text>}
      {!!message && <Text style={s.label} accessibilityLiveRegion="polite">{message}</Text>}
      {quote &&
        refundLines(quote, ro, admin, action !== undefined).map((line, i) => (
          <Text key={i} style={s.detail}>
            {line}
          </Text>
        ))}
      {quote?.eligible && controls && (admin ? quote.refundKind === "technical" : organizer) && (
        <>
          {admin && field("evidence", controls.evidence)}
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
              {controls.confirm}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            testID="payment-submit-refund"
            disabled={busy || !decision}
            style={[
              s.button,
              { backgroundColor: flowColors.pink, opacity: busy || !decision?.confirmed ? 0.4 : 1 },
            ]}
            onPress={() => void run(true)}
          >
            <Text style={{ color: "#fff", fontWeight: "700" }}>
              {controls.submit}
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
