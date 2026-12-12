import React, { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef } from "react";
import { BackHandler, Platform } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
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

export function StudioBackBoundary({ enabled, step, back, children }: ReturnType<typeof useStudioBack> & {
  enabled: boolean; children: React.ReactElement;
}) {
  const swipe = useMemo(() => Gesture.Pan()
    .enabled(enabled && Platform.OS === "ios")
    .hitSlop({ left: 0, width: 28 })
    .activeOffsetX(16).failOffsetY([-14, 14]).maxPointers(1)
    .runOnJS(true)
    .onEnd(({ translationX, translationY, velocityX }, completed) => {
      if (completed && acceptsStudioSwipe(translationX, translationY, velocityX)) back();
    }), [enabled, back]);
  return <BackStep.Provider value={step}>
    {enabled && Platform.OS === "ios" ? <GestureDetector gesture={swipe}>{children}</GestureDetector> : children}
  </BackStep.Provider>;
}
