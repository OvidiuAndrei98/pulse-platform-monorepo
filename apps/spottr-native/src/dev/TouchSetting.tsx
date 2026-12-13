import React from "react";
import { Switch, View } from "react-native";
import { Fingerprint } from "lucide-react-native";
import { ProfileSettingsRow } from "../profile/ProfileSettingsRow";
import { profilePanel } from "../profile/settingsStyles";
import { toggleTouches, useTouches } from "./touchMode";

export function TouchSetting() {
  const enabled = useTouches();
  return <View style={[profilePanel, { marginTop: 16 }]}>
    <ProfileSettingsRow icon={Fingerprint} tileColor="#42adff" title="Touch Visualizer"
      trailing={<Switch accessibilityLabel="Touch Visualizer" testID="dev-touch-switch"
        value={enabled} onValueChange={toggleTouches} />} />
  </View>;
}
