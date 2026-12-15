import React, { useLayoutEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Download, Share2, X } from "lucide-react-native";
import { AppSideMenu } from "../ui/AppModal";
import { AppSheet } from "../ui/AppSheet";
import { AppSheetScrollView } from "../ui/AppSheetScrollView";
import { Text } from "../ui/Text";
import { usePreferences } from "../usePreferences";
import { flowColors as c } from "./flowTheme";

type Props = React.PropsWithChildren<{
  title: string;
  subtitle: string;
  page: number;
  hidden: boolean;
  busy: boolean;
  pager?: React.ReactNode;
  onExport?: (share: boolean) => void;
  onClose: () => void;
}>;

export function InvitationBatchPanel({ title, subtitle, page, hidden, busy, pager, onExport, onClose, children }: Props) {
  const { copy } = usePreferences("copy");
  const { bottom } = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [closing, setClosing] = useState(false);
  // QR preview and confirmation each present their own native modal. Retain
  // the offset here while the scroll view is unmounted, scoped to this page.
  const offset = useRef(0);
  useLayoutEffect(() => { offset.current = 0; }, [page]);
  const sideList = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const sheetList = useRef<React.ComponentRef<typeof AppSheetScrollView>>(null);
  if (hidden) return null;
  const desktop = width >= 760 && (height >= 540 || width > 960);
  const close = () => {
    if (busy) return;
    if (desktop) onClose();
    else setClosing(true);
  };
  const caption = <Text numberOfLines={1} style={styles.caption}>{subtitle}</Text>;
  const footer = pager || onExport ? (
    <View testID="guest-batch-footer" style={[styles.footer, !desktop && { paddingBottom: Math.max(12, bottom) }]}>
      {pager}
      {onExport && <View style={styles.actions}>
        {[false, true].map(share => {
          const Icon = share ? Share2 : Download;
          return <Pressable key={String(share)} accessibilityRole="button"
            testID={share ? "flow-guests-share" : "flow-guests-pdf"}
            disabled={busy} onPress={() => onExport(share)}
            style={[styles.button, !share && {backgroundColor:c.pink}, busy && {opacity:0.5}]}>
            {width > 370 && <Icon color="white" size={16} />}
            <Text style={styles.label}>{copy(share ? "invitations.share" : "invitations.downloadPdf")}</Text>
          </Pressable>;
        })}
      </View>}
    </View>
  ) : null;
  const scroll = {
    testID: "guest-ticket-list",
    style: styles.scroll,
    contentContainerStyle: styles.body,
    onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      offset.current = Math.max(0, event.nativeEvent.contentOffset.y);
    },
    onContentSizeChange: () => {
      const list = desktop ? sideList.current : sheetList.current;
      if (offset.current > 0) list?.scrollTo({ y: offset.current, animated: false });
    },
  };
  if (desktop) {
    return <AppSideMenu open title={title} onClose={close} scrollable={false}>
      <View testID="guest-batch-panel" style={styles.scroll}>
        {caption}
        <ScrollView key={page} ref={sideList} {...scroll}>{children}</ScrollView>
        {footer}
      </View>
    </AppSideMenu>;
  }
  return <AppSheet open contentSized testID="guest-batch-panel" label={copy("common.close")}
    closing={closing} onClose={onClose} onRequestClose={close} dismissible={!busy} footer={footer}>
    <View style={styles.header}>
      <Text accessibilityRole="header" numberOfLines={1} style={styles.title}>{title}</Text>
      <Pressable testID="guest-batch-close" accessibilityRole="button" accessibilityLabel={copy("common.close")}
        disabled={busy} onPress={close} style={styles.close}><X size={18} color={c.ink}/></Pressable>
    </View>
    {caption}
    <AppSheetScrollView key={page} ref={sheetList} enableFooterMarginAdjustment={false} {...scroll}>{children}</AppSheetScrollView>
  </AppSheet>;
}

const styles = StyleSheet.create({
  scroll: { flex: 1, minHeight: 0 },
  header: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 20 },
  title: { flex: 1, fontSize: 18, fontWeight: "700", color: c.ink },
  close: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 22, backgroundColor: "#ffffff0e" },
  caption: { fontSize: 14, color: c.muted, paddingHorizontal: 20, paddingBottom: 12, borderBottomWidth: 1, borderColor: c.line },
  body: { paddingHorizontal: 20, paddingBottom: 12 },
  footer: { flexShrink: 0, borderTopWidth: 1, borderColor: c.line, gap: 8, paddingVertical: 12, paddingHorizontal: 20 },
  actions: { flexDirection: "row", gap: 8 },
  button: { flex: 1, minHeight: 44, borderRadius: 24, backgroundColor: "#ffffff10", alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 6 },
  label: { color: "white", fontWeight: "600", fontSize: 14, textAlign: "center", flexShrink: 1 },
});
