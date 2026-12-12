import React, { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef } from "react";
import { BackHandler, Platform } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useReducedMotionPreference } from "../ui/useReducedMotionPreference";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import { acceptsStudioSwipe } from "./studioNavigation";

type Handler = () => void;
const BackStep = createContext<React.RefObject<Handler | undefined> | null>(null);

// The visible editor, scanner or operation can own a step inside its section.
export function useStudioBackStep(step?: Handler) {
  const owner = useContext(BackStep);
  useLayoutEffect(() => {
    if (!owner || !step) return;
    owner.current = step;
    return () => { if (owner.current === step) owner.current = undefined; };
  }, [owner, step]);
}

// Keep gesture callbacks stable without capturing a previous tab or permission.
export function useStudioAction<Args extends unknown[], Result>(handler: (...args: Args) => Result) {
  const latest = useRef(handler);
  useLayoutEffect(() => { latest.current = handler; });
  return useCallback((...args: Args) => latest.current(...args), []);
}

export function useStudioBack(enabled: boolean, pop: Handler) {
  const step = useRef<Handler | undefined>(undefined);
  const navigation = useNavigation();
  const back = useStudioAction(() => {
    if (!navigation.isFocused()) return;
    (step.current ?? pop)();
  });
  useFocusEffect(useCallback(() => {
    if (!enabled || Platform.OS === "web") return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      back();
      return true;
    });
    const unsubscribe = navigation.addListener("beforeRemove", event => {
      // Explicit exits (logout, Open SPOTTR, Admin) use different actions.
      if (event.data.action.type !== "GO_BACK" && event.data.action.type !== "POP") return;
      event.preventDefault();
      back();
    });
    return () => { subscription.remove(); unsubscribe(); };
  }, [enabled, navigation, back]));
  return { back, step };
}

// A child handles the same guarded Back action as its chevron. Keep the
// gesture host mounted when a detail temporarily covers its parent.
const InStudio = createContext(false);

function StudioSwipe({ enabled, back, children, root }: {
  enabled: boolean; back: Handler; children: React.ReactElement; root: boolean;
}) {
  const reduced = useReducedMotionPreference();
  const drag = useSharedValue(0);
  const motion = useAnimatedStyle(() => ({ transform: [{ translateX: drag.value }] }));
  const swipe = useMemo(() => Gesture.Pan()
    .enabled(enabled)
    .hitSlop({ left: 0, width: 28 })
    .activeOffsetX(16).failOffsetY([-14, 14]).maxPointers(1)
    .onUpdate(({ translationX }) => {
      if (!reduced && !root) drag.value = Math.max(0, translationX);
    })
    .onEnd(({ translationX, translationY, velocityX }, completed) => {
      if (completed && acceptsStudioSwipe(translationX, translationY, velocityX)) runOnJS(back)();
    })
    .onFinalize(() => {
      // Guarded operations may decline the pop. In that case settle back.
      drag.value = withTiming(0, { duration: reduced ? 0 : 175 });
    }), [enabled, back, root, reduced, drag]);
  return <GestureDetector gesture={swipe}>
    <Animated.View collapsable={false} style={[{ flex: 1 }, motion]}>{children}</Animated.View>
  </GestureDetector>;
}

export function StudioBackBoundary({ enabled, step, back, children, studioRoot = false }: ReturnType<typeof useStudioBack> & {
  enabled: boolean; children: React.ReactElement;
  studioRoot?: boolean;
}) {
  const studio = useContext(InStudio) || studioRoot;
  const swipe = useMemo(() => Gesture.Pan()
    .enabled(enabled && Platform.OS === "ios")
    .hitSlop({ left: 0, width: 28 })
    .activeOffsetX(16).failOffsetY([-14, 14]).maxPointers(1)
    .runOnJS(true)
    .onEnd(({ translationX, translationY, velocityX }, completed) => {
      if (completed && acceptsStudioSwipe(translationX, translationY, velocityX)) back();
    }), [enabled, back]);
  if (studio && Platform.OS === "ios") return <InStudio.Provider value>
    <BackStep.Provider value={step}>
      <StudioSwipe enabled={enabled} back={back} root={studioRoot}>{children}</StudioSwipe>
    </BackStep.Provider>
  </InStudio.Provider>;
  return <BackStep.Provider value={step}>
    {enabled && Platform.OS === "ios" ? <GestureDetector gesture={swipe}>{children}</GestureDetector> : children}
  </BackStep.Provider>;
}
