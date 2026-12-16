import React, { createContext, useContext, useEffect, useState } from "react";
import { View } from "react-native";
import { useIsFocused } from "@react-navigation/native";

const SummaryVisible = createContext(true);

/** The mobile sections share a navigation route. A covered summary must
 * pause its queries and timers even though that route is still focused. */
export function useSummaryFocus() {
  const focused = useIsFocused();
  const visible = useContext(SummaryVisible);
  return focused && visible;
}

export function SummaryPane({ visible, children }: { visible: boolean; children: React.ReactNode }) {
  const [visited, setVisited] = useState(visible);
  useEffect(() => {
    if (visible && !visited) setVisited(true);
  }, [visible, visited]);
  if (!visible && !visited) return null;
  return <SummaryVisible.Provider value={visible}>
    <View style={{ display: visible ? "flex" : "none", gap: 16 }}
      pointerEvents={visible ? "auto" : "none"} aria-hidden={!visible}
      importantForAccessibility={visible ? "auto" : "no-hide-descendants"}>
      {children}
    </View>
  </SummaryVisible.Provider>;
}
