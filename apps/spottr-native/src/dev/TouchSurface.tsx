import React, { useEffect } from "react";
import { AppState, DevSettings, Platform, View, type GestureResponderEvent, type ViewProps } from "react-native";
import { requireNativeView, requireOptionalNativeModule } from "expo";
import { FullWindowOverlay } from "react-native-screens";
import { GestureDetector, GestureStateManager, useManualGesture } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { toggleTouches, useTouches } from "./touchMode";

const name = "Toggle Touch Visualizer";
if (requireOptionalNativeModule("ExpoDevMenu")) {
  const menu: typeof import("expo-dev-client") = require("expo-dev-client");
  void menu.registerDevMenuItems([{ name, callback: toggleTouches, shouldCollapse: true }])
    .catch(() => DevSettings.addMenuItem(name, toggleTouches));
} else {
  DevSettings.addMenuItem(name, toggleTouches);
}

const Anchor = Platform.OS === "ios" && requireOptionalNativeModule("SpottrTouchVisualizer")
  ? requireNativeView<ViewProps>("SpottrTouchVisualizer") : null;

function usePoint(enabled: boolean) {
  const position = useSharedValue({ x: 0, y: 0 });
  const opacity = useSharedValue(0);
  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: position.value.x }, { translateY: position.value.y }],
    opacity: opacity.value,
  }));
  useEffect(() => {
    if (!enabled) return;
    const sub = AppState.addEventListener("change", state => {
      if (state !== "active") opacity.value = 0;
    });
    return () => { sub.remove(); opacity.value = 0; };
  }, [enabled, opacity]);
  const dot = enabled && <Animated.View pointerEvents="none" accessible={false}
    importantForAccessibility="no-hide-descendants" style={[{
      position: "absolute", left: -15, top: -15, width: 30, height: 30, borderRadius: 15,
      backgroundColor: "white", zIndex: 10000,
    }, style]} />;
  return { position, opacity, dot };
}

// The native detector observes raw moves even after a ScrollView takes over
// Android's JS responder. It never activates, claims a responder or blocks a peer.
export function AndroidSurface({ children, ...props }: ViewProps) {
  const enabled = useTouches();
  const { position, opacity, dot } = usePoint(enabled);
  const observer = useManualGesture({
    enabled, cancelsJSResponder: false, cancelsTouchesInView: false,
    onTouchesDown: event => {
      "worklet";
      const p = event.allTouches[0];
      if (p) {
        position.value = { x: p.x, y: p.y };
        opacity.value = 0.48;
      }
    },
    onTouchesMove: event => {
      "worklet";
      const p = event.allTouches[0];
      if (p) position.value = { x: p.x, y: p.y };
    },
    onTouchesUp: event => {
      "worklet";
      if (event.numberOfTouches === 0) GestureStateManager.fail(event.handlerTag);
    },
    onFinalize: () => {
      "worklet";
      opacity.value = withTiming(0, { duration: 150 });
    },
  });
  return <GestureDetector gesture={observer}>
    <View {...props}>{children}{dot}</View>
  </GestureDetector>;
}

// Expo Go cannot load local Swift modules. Capture passively at the React root
// without asking for responder ownership, including touches targeting portals.
function ExpoSurface({ children, ...props }: ViewProps) {
  const enabled = useTouches();
  const { position, opacity, dot } = usePoint(enabled);
  const follow = (event: GestureResponderEvent) => {
    const p = event.nativeEvent.touches[0];
    if (p) {
      position.value = { x: p.pageX, y: p.pageY };
      opacity.value = 0.48;
    } else opacity.value = withTiming(0, { duration: 150 });
  };
  return <View {...props} {...(enabled && {
    onTouchStartCapture: follow, onTouchMoveCapture: follow,
    onTouchEndCapture: follow, onTouchCancelCapture: follow,
  })}>
    {children}
    {enabled && <FullWindowOverlay unstable_accessibilityContainerViewIsModal={false}>{dot}</FullWindowOverlay>}
  </View>;
}

function WindowSurface({ children, ...props }: ViewProps) {
  const enabled = useTouches();
  return <View {...props}>
    {children}
    {enabled && Anchor && <Anchor pointerEvents="none" accessible={false}
      style={{ position: "absolute", width: 1, height: 1 }} />}
  </View>;
}

export const TouchSurface = Platform.OS === "android" ? AndroidSurface : Anchor ? WindowSurface : ExpoSurface;
