import { pageLayout } from "../ui/pageLayout";
import React from "react";
import { StyleSheet, View, useWindowDimensions } from "react-native";
import { ArrowRight, CalendarDays, Check, MapPin, Search } from "lucide-react-native";
import { promotionLabels } from "@packages/app-core/studio/promotions";
import type { promotionEventChoices } from "@packages/app-core/studio/promotions";
import { usePreferences } from "../usePreferences";
import { Text } from "../ui/Text";
import { EventImage } from "../ui/common";
import { colors } from "../ui/theme";
import { DesktopTableRow } from "./DesktopTableRow";
import { d } from "./DesktopLedger";
import { SettingsBack } from "./SettingsBack";
import { useFlowText } from "./FlowControls";
import { StudioSearch } from "./StudioFilters";
import { studioTitleRow, flowColors as c } from "./flowTheme";

type HeadingProps = { step: 0 | 1 | 2; horizontal: boolean; back(): void };

export function PromotionHeading({ step, horizontal, back }: HeadingProps) {
  const { t, language } = useFlowText();
  const { width, fontScale } = useWindowDimensions();
  const small = width < 360 * fontScale;
  const labels = promotionLabels(language).steps;
  const stack = width < 760 && width - 40 < 272 * fontScale;
  return <View style={[s.head, horizontal && s.across]}>
    <View style={studioTitleRow}>
      <SettingsBack onPress={back} />
      <Text testID="flow-adv-title" accessibilityRole="header" style={[d.title, !horizontal && s.mobileTitle]}>
        {t("mNewPromo")}
      </Text>
    </View>
    <View style={[s.steps, horizontal && { gap: 8 }, stack && s.vertical]} accessible
      accessibilityLiveRegion="polite" accessibilityLabel={`${step + 1} / 3 · ${labels[step]}`}>
      {labels.map((label, index) => {
        const stepLabel = <>
          <View style={[s.disc, small && !stack && s.smallDisc, stack && { minWidth: 22 * fontScale }, step > index && s.done, step === index && s.current]}>
            {step > index ? <Check size={14} color="#ff6086" /> :
              <Text style={[s.caption, step === index && s.active]}>{index + 1}</Text>}
          </View>
          <Text style={[s.caption, small && !stack && { fontSize: 12 }, step === index && s.active]}>{label}</Text>
        </>;
        if (stack) return <View style={[s.line, { gap: 8 }]} key={label}>{stepLabel}</View>;
        return <React.Fragment key={label}>
          {index > 0 && <View style={[s.connector, horizontal ? { width: 32 } : { flex: 1 }]} />}
          {stepLabel}
        </React.Fragment>;
      })}
    </View>
  </View>;
}

type PickerProps = {
  choices: ReturnType<typeof promotionEventChoices>;
  query: string;
  search(value: string): void;
  select(id: string): void;
  compact: boolean;
};

export function PromotionEventPicker({ choices, query, search, select, compact }: PickerProps) {
  const { t } = useFlowText();
  const { copy } = usePreferences("copy");
  const EmptyIcon = query.trim() ? Search : CalendarDays;
  return <View style={{ gap: 16 }}>
    <View style={[{ gap: 14 }, !compact && s.across]}>
      <View style={d.line}>
        <Text accessibilityRole="header" style={d.heading}>{t("advPick")}</Text>
        <Text style={s.count} accessibilityLiveRegion="polite">{choices.length}</Text>
      </View>
      <View style={[s.line, !compact && { width: 300 }]}>
        <StudioSearch query={query} placeholder={t("advSearch")} onQueryChange={search} />
      </View>
    </View>
    {choices.length > 0 ? <View style={s.events}>
      {choices.map((item, index) => (
        <DesktopTableRow key={item.id} testID={"flow-adv-edition-" + item.id}
          first={!index} inset={compact ? 14 : 20} style={{ gap: compact ? 12 : 18, paddingVertical: 14 }}
          onPress={() => select(item.id)}>
          <View style={[s.art, compact && { width: 60 }]}>
            {item.bannerUrl ? <EventImage style={StyleSheet.absoluteFill} uri={item.bannerUrl} fallback="neutral" fadeIn={false} />
              : <CalendarDays size={20} color={c.muted} />}
          </View>
          <View style={[s.info, !compact && s.across]}>
            <View style={[{ gap: 5 }, !compact && { flex: 1 }]}>
              <Text style={s.title}>{item.title || t("filter.noTitle")}</Text>
              <View style={[s.line, { gap: 5 }]}>
                {!compact && <MapPin size={14} color={c.muted} />}
                <Text style={s.caption}>{item.venue || t("filter.noVenue")}</Text>
              </View>
            </View>
            <View style={[s.line, s.date, !compact && { maxWidth: "48%" }]}>
              {item.live && <Text style={[s.caption, { color: c.green }]}>{t("advLive")}</Text>}
              {!compact && <CalendarDays size={15} color={c.muted} />}
              <Text style={[s.caption, s.time]}>{item.schedule}</Text>
            </View>
          </View>
          <View style={!compact && s.arrow}><ArrowRight color={c.muted} size={18} /></View>
        </DesktopTableRow>
      ))}
    </View> : <View style={[s.events, s.empty]}>
      <EmptyIcon size={24} color={c.muted} />
      <Text accessibilityLiveRegion="polite" style={[s.title, s.center]}>
        {query.trim() ? t("filter.noMatches") : copy("promotions.noEligibleEvents")}
      </Text>
      {!query.trim() && <Text style={[s.caption, s.center]}>{t("advHelp")}</Text>}
    </View>}
  </View>;
}

const s = StyleSheet.create({
  head: { gap: pageLayout.sectionGap, paddingBottom: pageLayout.sectionGap, borderBottomWidth: 1, borderColor: c.line },
  line: { flexDirection: "row", alignItems: "center" },
  across: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  mobileTitle: { fontSize: 22, lineHeight: 28, letterSpacing: -1, flexShrink: 1 },
  vertical: { flexDirection: "column", alignItems: "stretch", gap: 8 },
  steps: { flexDirection: "row", alignItems: "center", gap: 5 },
  connector: { height: 1, backgroundColor: "#ffffff30" },
  disc: { alignItems: "center", justifyContent: "center", width: 24, minHeight: 24, borderRadius: 16, backgroundColor: "#242429" },
  smallDisc: { width: 20, minHeight: 20 },
  current: { backgroundColor: colors.action },
  done: { backgroundColor: "#ff044625" },
  active: { color: c.ink, fontWeight: "600" },
  caption: { fontSize: 13, lineHeight: 18, letterSpacing: -.15, color: c.muted, flexShrink: 1 },
  count: { color: c.muted, fontSize: 13, fontWeight: "600", backgroundColor: "#242429",
    paddingVertical: 4, paddingHorizontal: 9, borderRadius: 14, overflow: "hidden" },
  events: { borderRadius: 18, backgroundColor: c.panel, overflow: "hidden" },
  art: { width: 102, height: 64, borderRadius: 10, overflow: "hidden", backgroundColor: "#28282f", alignItems: "center", justifyContent: "center" },
  info: { flex: 1, minWidth: 0, gap: 5 },
  title: { color: c.ink, fontWeight: "600", fontSize: 16, letterSpacing: -.4 },
  date: { flexWrap: "wrap", gap: 6 },
  time: { color: "#dedee4", fontVariant: ["tabular-nums"] },
  arrow: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: "#ffffff0d" },
  empty: { paddingVertical: 48, paddingHorizontal: 24, gap: 12, alignItems: "center" },
  center: { textAlign: "center" },
});
