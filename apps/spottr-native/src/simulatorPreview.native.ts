import Constants from "expo-constants";
import { REMOTE_API_URL } from "./config.shared";
import { resolveSimulatorPreview } from "./simulatorPreviewModel";
export const simulatorPreview = resolveSimulatorPreview(
  process.env.EXPO_PUBLIC_SPOTTR_SIMULATOR,
  process.env.EXPO_PUBLIC_SIMULATOR_BRIDGE,
  REMOTE_API_URL,
  Constants.expoConfig?.hostUri,
);
