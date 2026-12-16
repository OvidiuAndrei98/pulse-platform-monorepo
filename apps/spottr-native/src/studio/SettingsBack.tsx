import React, { createContext, useCallback, useContext, useLayoutEffect, useState } from "react";
import { Platform, ScrollView, StyleSheet, View } from "react-native";
import { useIsFocused } from "@react-navigation/native";
import { useStudioAction } from "../dashboard/StudioBack";
import { pageLayout } from "../ui/pageLayout";
import { brief } from "./briefStyles";
import { FlowBack } from "./FlowControls";
import { useFlowLayout } from "./flowTheme";

type Action = () => void;
type Slot = { back: Action; focused: boolean };
type Register = (slot: Slot) => () => void;
const RegisterBack = createContext<Register | null>(null);
const Pinned = createContext(false);

// A single page takes its own arrow with it when leaving Settings. Only
// adjacent, mounted headers with the same geometry can share a stationary one.
export function sharedBack(slots: readonly Slot[]) {
  return slots.length > 1 ? slots.find(slot => slot.focused)?.back : undefined;
}

export function SettingsBackHost({ children }: { children: React.ReactNode }) {
  const { top, pad, wide } = useFlowLayout();
  const [slots, setSlots] = useState<Slot[]>([]);
  const register = useCallback<Register>(slot => {
    setSlots(previous => [...previous, slot]);
    return () => setSlots(previous => previous.filter(item => item !== slot));
  }, []);
  if (Platform.OS !== "ios" || Platform.isPad) return children;
  const back = wide ? undefined : sharedBack(slots);
  return <RegisterBack.Provider value={wide ? null : register}>
    <Pinned.Provider value={!!back}>
      <View style={s.fill}>
        {children}
        {back && <View style={{ position: "absolute", top, left: pad }}>
          <FlowBack onPress={back} />
        </View>}
      </View>
    </Pinned.Provider>
  </RegisterBack.Provider>;
}

export function SettingsBack({ onPress }: { onPress: Action }) {
  const register = useContext(RegisterBack);
  const pinned = useContext(Pinned);
  const focused = useIsFocused();
  const back = useStudioAction(onPress);
  // Keep the original route's exit guard. UIKit owns interactive pop and cancel.
  useLayoutEffect(() => register?.({ back, focused }), [register, back, focused]);
  if (!register) return <FlowBack onPress={onPress} />;
  return <View style={s.slot}>{!pinned && <FlowBack onPress={onPress} />}</View>;
}

// A scrolled landing page must still have a real slot at the same safe-area offset.
export function SettingsLanding({ id, header, children }: {
  id: string; header: React.ReactNode; children: React.ReactNode;
}) {
  const fixed = !!useContext(RegisterBack);
  const { top, pad, bottom } = useFlowLayout();
  return <View style={s.fill}>
    {fixed && <View style={{ paddingTop: top, paddingHorizontal: pad }}>{header}</View>}
    <ScrollView testID={id} contentContainerStyle={[brief.stack, {
      paddingHorizontal: pad, paddingTop: fixed ? brief.stack.gap : top, paddingBottom: bottom + 32,
    }]}>
      {!fixed && header}
      {children}
    </ScrollView>
  </View>;
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  slot: { alignSelf: "flex-start", width: pageLayout.headerHeight, height: pageLayout.headerHeight },
});
