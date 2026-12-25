import { Platform, type ViewStyle } from "react-native";
import { profilePanel } from "../profile/settingsStyles";

export const phonePanel = Platform.OS === "web"
  ? { ...profilePanel, cornerShape: "superellipse(1.5)" } as ViewStyle
  : profilePanel;
