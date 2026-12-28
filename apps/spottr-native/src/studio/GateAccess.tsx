import React, { useEffect, useState } from "react";
import { AppState, Keyboard, StyleSheet, View } from "react-native";
import { Check, CheckCircle2, Copy, Link2, ScanLine } from "lucide-react-native";
import { gateHistoryLimit, gateNameLimit, gateState, gateTime, type GateEntry } from "@packages/app-core/studio/gateAccess";
import QRCode from "react-native-qrcode-svg";
import { ActionButton } from "../ui/ActionButton";
import { FormInput } from "../ui/FormInput";
import { Text } from "../ui/Text";
import { colors } from "../ui/theme";
import { DateTimeField } from "../dashboard/DateTimeField";
import { useFlowText } from "./FlowControls";
import { flowColors as c } from "./flowTheme";

type Props = {
  editable: boolean;
  busy: boolean;
  valid: boolean;
  disabled: boolean;
  label: string;
  start: string;
  end: string;
  link: string;
  opening?: string;
  closing?: string;
  invalidClock: boolean;
  copied: boolean;
  entries: GateEntry[];
  onLabel(value: string): void;
  onStart(value: string): void;
  onEnd(value: string): void;
  onCreate(): void;
  onCopy(): void;
  onReset(): void;
  onRevoke(item: GateEntry): void;
};

export function GateAccess(props: Props) {
  const { t, language } = useFlowText();
  const [shown, show] = useState(false);
  useEffect(() => {
    show(false);
    const subscription = AppState.addEventListener("change",state=>{ if(state!=="active") show(false); });
    return () => subscription.remove();
  }, [props.link]);
  const { busy, label, start, end, copied } = props;

  if (props.link) return <View style={s.content}>
    <View accessibilityLiveRegion="polite" style={s.ready}>
      <CheckCircle2 size={30} color={c.green} />
      <Text style={s.heading}>{t("gateReady")}</Text>
      <Text style={[s.strong, { marginTop: 10 }]}>{label.trim()}</Text>
      <Text style={s.note}>{gateTime(language, start, end, true)}</Text>
    </View>
    <Text style={[s.note, { textAlign: "center" }]}>{t("gateOnce")}</Text>
    <ActionButton tone="secondary" testID="flow-team-gateQR" accessibilityState={{ expanded: shown }}
      title={t(shown ? "gateQRHide" : "gateQR")}
      onPress={() => show(!shown)} />
    {shown && <View style={{alignItems:"center",gap:12}}>
      <Text style={s.strong}>{t("gateOnly")}</Text>
      <View style={{backgroundColor:"white",padding:16,borderRadius:16}} accessibilityElementsHidden aria-hidden>
        <QRCode value={props.link} size={190} ecl="M" />
      </View>
    </View>}
    <ActionButton size="large" testID={copied ? "flow-team-gateCopied" : "flow-team-gateCopy"}
      onPress={props.onCopy} disabled={busy} title={t(copied ? "gateCopied" : "gateCopy")}
      icon={copied ? <Check size={18} /> : <Copy size={18} />} />
    <ActionButton tone="ghost" testID="gate-new" onPress={props.onReset} disabled={busy} title={t("gateNew")} />
  </View>;

  return <View style={s.content}>
    {props.editable && <View style={{gap: 16}}>
      <View style={{ gap: 8 }}>
        <Text style={s.note}>{t("gateLabel")}</Text>
        <FormInput testID="flow-gate-name" accessibilityLabel={t("gateLabel")} placeholder={t("gateExample")}
          value={label} editable={!busy} maxLength={gateNameLimit} onChangeText={props.onLabel}
          returnKeyType="done" onSubmitEditing={Keyboard.dismiss} />
      </View>
      <Text style={s.note}>{t("editor.zone")}{props.opening && props.closing &&
        " · " + t("editor.program") + " " + gateTime(language, props.opening, props.closing, true) + "\n" + t("gatePrep")}</Text>
      <View style={s.dates} pointerEvents={busy ? "none" : "auto"}>
        <View style={s.field}>
          <DateTimeField label={t("gateFrom")} variant="scanner" value={start} onChange={props.onStart} />
        </View>
        <View style={s.field}>
          <DateTimeField label={t("gateUntil")} variant="scanner" value={end} onChange={props.onEnd} />
        </View>
      </View>
      {!props.valid && <Text accessibilityLiveRegion="polite" style={[s.note,{color:colors.danger}]}>{t(props.invalidClock ? "editor.dst":"gateTimeError")}</Text>}
      <View style={[s.panel, s.scope]}>
        <ScanLine color="#ff527d" size={21} />
        <View style={s.meta}><Text style={s.strong}>{t("gateSummary")}</Text><Text style={s.note}>{t("gateHint")}</Text></View>
      </View>
      <ActionButton size="large" testID="flow-team-gateMake" icon={<Link2 size={19} />} busy={busy}
        title={t("gateMake")} disabled={props.disabled || !label.trim() || !props.valid} onPress={props.onCreate} />
    </View>}
    {props.entries.length > 0 && <GateHistory {...props} />}
  </View>;
}

import { gateLabel } from "@packages/app-core/studio/phoneEvent";
import { useStudioDesktop } from "./useStudioDesktop";
export function GateHistory({ entries, onRevoke, busy }: Pick<Props, "entries" | "onRevoke" | "busy">) {
  const desktop=useStudioDesktop();
  const { t, language } = useFlowText();
  const [expanded, setExpanded] = useState(false);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return <View style={s.history} testID="gate-history">
    <View style={s.row}>
      <Text accessibilityRole="header" style={s.heading}>{t("gateHistory")}</Text>
      <Text style={s.status}>{entries.length}</Text>
    </View>
    <View style={s.panel}>
      {(expanded ? entries : entries.slice(0, gateHistoryLimit)).map((item, index) => {
        const state = gateState(item, now);
        const active = state === "gateActive", scheduled = state === "gateScheduled";
        return <View key={item.id} style={[s.row, s.item, index > 0 && s.line]}>
          <View style={s.meta}>
            <View style={[s.row, {flexWrap:"wrap"}]}>
              <Text style={s.strong}>{desktop?item.label:gateLabel(item,entries)}</Text>
              <Text style={[s.status, active && s.active, scheduled && s.scheduled]}>{t(state)}</Text>
            </View>
            <Text style={s.note}>{gateTime(language, item.startsAt, item.endsAt, true)}</Text>
          </View>
          {(active || scheduled) && <ActionButton tone="ghost" style={s.revoke} testID="flow-access"
            disabled={busy} onPress={() => onRevoke(item)} accessibilityLabel={t("memberRevoke") + " · " + (desktop?item.label:gateLabel(item,entries))}>
            <Text style={s.remove}>{t("memberRevoke")}</Text>
          </ActionButton>}
        </View>;
      })}
    </View>
    {entries.length > gateHistoryLimit && <ActionButton tone="ghost" accessibilityState={{expanded}}
      title={t(expanded ? "gateLess" : "gateMore")} onPress={() => setExpanded(!expanded)} />}
  </View>;
}

const s = StyleSheet.create({
  content: { gap:22 },
  dates: { flexDirection:"row", gap:12, flexWrap:"wrap" },
  field: { minWidth:144, flex:1 },
  row: { flexDirection:"row", alignItems:"center", gap:8 },
  panel: { paddingHorizontal:14, borderRadius:16, borderWidth:1, borderColor:"#ffffff0f", backgroundColor:colors.surface },
  scope: { flexDirection:"row", gap:12, paddingVertical:14 },
  ready: { alignItems:"center", gap:6, paddingTop:18 },
  history: { gap:12, paddingTop:20, borderTopWidth:1, borderColor:c.line },
  item: { paddingVertical:14 },
  line: { borderTopWidth:1, borderColor:c.line },
  heading: { color:c.ink, fontSize:18, fontWeight:"600", letterSpacing:-.45 },
  strong: { color:c.ink, fontSize:15, fontWeight:"600", flexShrink:1 },
  meta: { flex:1, minWidth:0, gap:5 },
  note: { color:c.muted, fontSize:13, lineHeight:19 },
  status: { fontWeight:"600", fontSize:12, paddingHorizontal:8, paddingVertical:3, overflow:"hidden", borderRadius:16, backgroundColor:"#ffffff0c", color:c.muted },
  active: { backgroundColor:"#63e6b418", color:c.green },
  scheduled: { backgroundColor:"#ffbe5515", color:"#ffcf87" },
  revoke: { paddingHorizontal:9, marginRight:-6 },
  remove: { color:colors.danger, fontSize:13, fontWeight:"600" },
});
