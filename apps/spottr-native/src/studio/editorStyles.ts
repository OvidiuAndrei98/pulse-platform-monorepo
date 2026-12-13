import { StyleSheet } from "react-native";
import { flowColors as c } from "./flowTheme";

export const e = StyleSheet.create({
  line: { flexDirection: "row", alignItems: "center" },
  title: { color: c.ink, fontWeight: "700", fontSize: 20, lineHeight: 25, letterSpacing: -.94, flexShrink: 1 },
  section: { color: c.ink, fontWeight: "700", fontSize: 18, lineHeight: 23, letterSpacing: -.75, flexShrink: 1 },
  label: { fontSize: 13, lineHeight: 17, color: c.muted, letterSpacing: -.22, flexShrink: 1 },
  error: { fontSize: 13.5, lineHeight: 18, color: "#FF668E", letterSpacing: -.2, flexShrink: 1 },
  text: { fontSize: 16, lineHeight: 21, color: c.ink, letterSpacing: -.34, flexShrink: 1 },
  strong: { fontSize: 15, lineHeight: 19, color: c.ink, fontWeight: "500", letterSpacing: -.4, flexShrink: 1 },
  control: { backgroundColor: "#1B1B1F", borderRadius: 15, borderWidth: 1, borderColor: "#FBFBFC16",
    minHeight: 53, paddingVertical: 11, paddingHorizontal: 14, borderCurve: "continuous" },
  option: { backgroundColor: "#1B1B20", borderWidth: 1, borderColor: "#FBFBFC12", borderRadius: 18, borderCurve: "continuous" },
  box: { backgroundColor: "#17171C", borderWidth: 1, borderColor: "#FBFBFC0F", borderRadius: 18, borderCurve: "continuous" },
  chip: { minHeight: 36, paddingHorizontal: 10, paddingVertical: 5, gap: 6, backgroundColor: "#111116D9",
    borderWidth: 1, borderColor: c.line, borderRadius: 24, flexDirection: "row", alignItems: "center", flexShrink: 1 },
  link: { fontSize: 14, color: "#FF3363", fontWeight: "600", flexShrink: 1 },
});
