import { StyleSheet } from "react-native";
import { colors } from "../ui/theme";

export const profilePanel = {borderRadius:26,borderCurve:'continuous' as const,backgroundColor:colors.profilePanel,overflow:'hidden' as const};

export const settingsStyles = StyleSheet.create({
  section: { fontSize: 18, fontWeight: "600", color: "white", marginTop: 24, marginBottom: 12 },
  hint: { fontSize: 12, lineHeight: 18, color: colors.muted, marginTop: 3 },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: "#38383a", marginLeft: 54, marginRight: 14 },
  settingsRow: { minHeight: 50, paddingVertical: 9, paddingHorizontal: 14 },
  compactRow: { gap: 8, paddingHorizontal: 10 },
  compactSeparator: { marginLeft: 46, marginRight: 10 },
  settingsSelected: { backgroundColor: "#252527" },
  settingsPressed: { backgroundColor: "#303032" },
  settingsDisabled: { opacity: 0.5 },
  settingsTile: { width: 28, height: 28, flexShrink: 0, borderRadius: 8, borderCurve: "continuous", backgroundColor: "#121214", alignItems: "center", justifyContent: "center" },
  settingsLabel: { fontSize: 16, lineHeight: 22, fontWeight: "500" },
  settingsValue: { maxWidth: "44%", color: colors.muted, fontSize: 15, textAlign: "right" },
  rowLabel: { fontSize: 14, lineHeight: 20, fontWeight: "600" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 16,
    minHeight: 60,
  },
  rowIcon: {
    width: 20,
    height: 24,
    alignItems: "center",
    justifyContent: "center",
  },
});
