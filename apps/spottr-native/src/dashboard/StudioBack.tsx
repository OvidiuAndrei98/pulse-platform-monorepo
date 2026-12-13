import React, { createContext, useCallback, useContext, useLayoutEffect, useRef } from "react";
import { BackHandler, Platform } from "react-native";
import { useFocusEffect, useNavigation, usePreventRemove } from "@react-navigation/native";

export const StudioNativeRoute = createContext(false);

type Handler = () => void;
const BackStep = createContext<React.RefObject<Handler | undefined> | null>(null);

// Native-stack emits POP for a completed system swipe. Only an internal step
// (e.g. review before saving) may consume it. Explicit exits and sign-out pass through.
function useStepGuard(enabled: boolean, step?: Handler) {
  const native = useContext(StudioNativeRoute);
  const navigation = useNavigation();
  usePreventRemove(native && enabled, ({ data }) => {
    if (navigation.isFocused() && step && data.action.type === "POP") step();
    else navigation.dispatch(data.action);
  });
}

// The visible editor, scanner or operation can own a step inside its section.
export function useStudioBackStep(step?: Handler) {
  const owner = useContext(BackStep);
  useStepGuard(!!owner && !!step, step);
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

export function useStudioBack(enabled: boolean, pop: Handler, hasLocalStep = false) {
  const step = useRef<Handler | undefined>(undefined);
  const navigation = useNavigation();
  const back = useStudioAction(() => {
    if (!navigation.isFocused()) return;
    (step.current ?? pop)();
  });
  useStepGuard(enabled && hasLocalStep, back);
  useFocusEffect(useCallback(() => {
    if (!enabled || Platform.OS !== "android") return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      back();
      return true;
    });
    return () => subscription.remove();
  }, [enabled, back]));
  return { back, step };
}

export function StudioBackBoundary({ enabled, step, children }: ReturnType<typeof useStudioBack> & {
  enabled: boolean;
  children: React.ReactElement;
  studioRoot?: boolean;
}) {
  return <BackStep.Provider value={enabled ? step : null}>{children}</BackStep.Provider>;
}
