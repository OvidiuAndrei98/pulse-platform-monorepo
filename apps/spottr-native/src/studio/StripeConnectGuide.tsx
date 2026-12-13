import React, { useState } from "react";
import { Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import { ChevronDown, ChevronRight, FileText, Landmark, ReceiptText, ShieldCheck, Ticket, Wallet } from "lucide-react-native";
import { usePreferences } from "../usePreferences";
import { Text } from "../ui/Text";
import { FlowButton } from "./FlowControls";
import { flowColors as c } from "./flowTheme";

const payments = [
  ["ticket", Ticket], ["balance", Wallet], ["bank", Landmark],
] as const;
const steps = ["company", "agreement", "stripe"] as const;
const topics = [["fees", ReceiptText], ["responsibility", ShieldCheck]] as const;

export function StripeConnectGuide({ onAgreement }: { onAgreement(): void }) {
  const { copy } = usePreferences("copy");
  const t = (key: string) => copy("stripeConnect." + key);
  const { fontScale } = useWindowDimensions();
  const [width, setWidth] = useState(0);
  const [expanded, setExpanded] = useState<string>();
  const available = width / Math.max(1, fontScale);
  const wide = available >= 640;
  const vertical = width > 0 && available < 250;
  return (
    <View testID="organizer-stripe-information" style={s.page}
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}>
      <View style={[s.panel, s.hero, wide && s.heroWide]}>
        <View style={vertical ? s.vertical : s.route}>
          {payments.map(([key, Icon], i) => (
            <View key={key} style={vertical ? s.stationRow : s.station}>
              {i > 0 && !vertical && (
                <View style={s.arrow}>
                  <View style={s.track} />
                  <ChevronRight size={14} color={c.muted} style={{ marginLeft: -9 }} />
                </View>
              )}
              <View style={[s.badge, key === "balance" && s.wallet]}>
                <Icon color={c.ink} size={22} strokeWidth={1.9} />
              </View>
              <Text style={s.caption}>{t(key)}</Text>
            </View>
          ))}
        </View>
        <Text style={[s.body, wide ? s.leadWide : s.lead]}>{t("intro")}</Text>
      </View>
      <View testID="stripe-information-steps" style={[s.sections, wide && s.row]}>
        <View style={[s.section, wide && s.column]}>
          <Text accessibilityRole="header" style={s.heading}>{t("setup")}</Text>
          <View style={s.timeline}>
            {steps.map((key, index) => (
              <View key={key} style={s.step}>
                <View style={s.index}>
                  <View style={s.number}><Text style={s.digit}>{index + 1}</Text></View>
                  {index !== steps.length - 1 && <View style={s.line} />}
                </View>
                <View style={[s.description, index !== steps.length - 1 && s.spacing]}>
                  <Text style={s.label}>{t(key)}</Text>
                  <Text style={s.body}>{t(key + "Text")}</Text>
                </View>
              </View>
            ))}
          </View>
        </View>
        <View style={[s.section, wide && s.column]}>
          {wide && <Text accessibilityRole="header" style={s.heading}>{t("questions")}</Text>}
          <View style={[s.panel, s.topics]}>
            {topics.map(([key, Icon], i) => {
              const open = expanded === key;
              return <View key={key}>
                {i > 0 && <View style={s.separator} />}
                <Pressable testID={"stripe-guide-" + key} accessibilityRole="button"
                  accessibilityState={{ expanded: open }} onPress={() => setExpanded(open ? undefined : key)}
                  style={({ pressed }) => [s.toggle, pressed && { opacity: .7 }]}>
                  <Icon color={c.pink} size={19} />
                  <Text style={[s.label, s.question]}>{t(key)}</Text>
                  <ChevronDown size={17} color={c.muted} style={open && s.flipped} />
                </Pressable>
                {open && <Text testID={"stripe-guide-answer-" + key} style={[s.body, s.answer]}>{t(key + "Text")}</Text>}
              </View>;
            })}
          </View>
          <FlowButton id="stripe-guide-agreement" label={t("viewAgreement")} icon={FileText}
            squircle stacked compactStyle={{ minHeight: 48 }} onPress={onAgreement} />
        </View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  page: { gap: 24 },
  panel: { backgroundColor: c.panel, borderRadius: 22, borderCurve: "continuous" },
  hero: { paddingVertical: 17, paddingHorizontal: 10, gap: 13 },
  heroWide: { flexDirection: "row", alignItems: "center", paddingVertical: 26, paddingHorizontal: 22, gap: 32 },
  route: { flexDirection: "row", flexGrow: 1, flexBasis: "auto", maxWidth: 450, width: "100%", alignSelf: "center", flexShrink: 1 },
  vertical: { paddingHorizontal: 10, gap: 10 },
  station: { alignItems: "center", flex: 1, gap: 9 },
  stationRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  arrow: { position: "absolute", flexDirection: "row", alignItems: "center", top: 16,
    left: "-50%", width: "100%", paddingHorizontal: 28 },
  track: { height: 1, flex: 1, backgroundColor: "#67676F" },
  badge: { width: 46, height: 46, borderRadius: 23, alignItems: "center", justifyContent: "center", backgroundColor: "#2B2B31" },
  wallet: { backgroundColor: c.pink },
  caption: { fontSize: 13, lineHeight: 17, color: c.ink, fontWeight: "600", textAlign: "center", letterSpacing: -.3, flexShrink: 1 },
  body: { color: c.muted, fontSize: 14, lineHeight: 20, letterSpacing: -.2 },
  lead: { textAlign: "center", paddingHorizontal: 7 },
  leadWide: { flexGrow: 1, flexShrink: 0, flexBasis: "44%", fontSize: 16, lineHeight: 23 },
  sections: { gap: 24 },
  row: { flexDirection: "row", gap: 32 },
  section: { gap: 14 },
  column: { flex: 1, minWidth: 0 },
  heading: { color: c.ink, fontSize: 20, lineHeight: 25, letterSpacing: -.65, fontWeight: "700" },
  timeline: { paddingTop: 1 },
  step: { flexDirection: "row", gap: 12 },
  index: { alignItems: "center" },
  line: { flex: 1, width: 1, backgroundColor: "#39393F", marginVertical: 4 },
  number: { minWidth: 30, minHeight: 30, paddingHorizontal: 5, borderRadius: 999, alignItems: "center", justifyContent: "center", backgroundColor: "#381520" },
  digit: { color: "#FF507B", fontSize: 15, fontWeight: "700" },
  description: { flex: 1, gap: 4, paddingTop: 4 },
  spacing: { paddingBottom: 14 },
  label: { color: c.ink, fontSize: 16, lineHeight: 21, letterSpacing: -.4, fontWeight: "600" },
  topics: { paddingHorizontal: 17 },
  toggle: { flexDirection: "row", gap: 12, alignItems: "center", minHeight: 56, paddingVertical: 12 },
  question: { flex: 1, fontSize: 15, fontWeight: "500" },
  flipped: { transform: [{ rotate: "180deg" }] },
  separator: { marginLeft: 31, height: StyleSheet.hairlineWidth, backgroundColor: c.line },
  answer: { marginLeft: 31, paddingBottom: 18 },
});
