import { useCallback, useEffect, useRef } from "react";
import {
  Keyboard,
  Platform,
  type ScrollViewInstance,
  type TextInputInstance,
  type ViewInstance,
} from "react-native";
import { setupFieldScrollDelta } from "./setupLayout";

// FormScrollView follows the keyboard animation. Its native adjustment knows
// the text input rect only. Include the label and inline validation afterwards.
export function useSetupViewport() {
  const viewport = useRef<ViewInstance>(null);
  const footer = useRef<ViewInstance>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  const offset = useRef(0);
  const inputs = useRef(new Map<string, TextInputInstance>());
  const fields = useRef(new Map<string, ViewInstance>());
  const focused = useRef<string | undefined>(undefined);
  const keyboardTop = useRef(Infinity);
  const frame = useRef<number | undefined>(undefined);
  const nextFocus = useRef<number | undefined>(undefined);
  const measure = useCallback(() => {
    if (!focused.current) return;
    if (frame.current !== undefined) cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      frame.current = undefined;
      const key = focused.current;
      const field = key && fields.current.get(key);
      if (!field) return;
      viewport.current?.measureInWindow((_, top, _width, height) => {
        footer.current?.measureInWindow((_, footerTop, _width, footerHeight) => {
          field.measureInWindow((_, fieldTop, _width, fieldHeight) => {
            if (focused.current !== key || !height || !footerHeight) return;
            const delta = setupFieldScrollDelta(
              { top, height },
              { top: footerTop, height: footerHeight },
              { top: fieldTop, height: fieldHeight },
              keyboardTop.current,
            );
            if (Math.abs(delta) > 0.5) {
              scroll.current?.scrollTo({ y: Math.max(0, offset.current + delta), animated: false });
            }
          });
        });
      });
    });
  }, []);

  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", (event) => {
      keyboardTop.current = event.endCoordinates.screenY;
      measure();
    });
    const change =
      Platform.OS === "ios" &&
      Keyboard.addListener("keyboardDidChangeFrame", (event) => {
        keyboardTop.current = event.endCoordinates.screenY;
        measure();
      });
    const hide = Keyboard.addListener("keyboardDidHide", () => {
      keyboardTop.current = Infinity;
      measure();
    });
    return () => {
      show.remove();
      if (change) change.remove();
      hide.remove();
      if (frame.current !== undefined) cancelAnimationFrame(frame.current);
      if (nextFocus.current !== undefined) cancelAnimationFrame(nextFocus.current);
    };
  }, [measure]);

  const focus = (key: string) => {
    // Wait for a newly added row or validation message to be committed.
    if (nextFocus.current !== undefined) cancelAnimationFrame(nextFocus.current);
    nextFocus.current = requestAnimationFrame(() => {
      nextFocus.current = undefined;
      inputs.current.get(key)?.focus();
      focused.current = key;
      measure();
    });
  };
  const stopEditing = () => {
    if (nextFocus.current !== undefined) cancelAnimationFrame(nextFocus.current);
    focused.current = undefined;
    Keyboard.dismiss();
  };
  const fieldProps = (key: string) => ({
    collapsable: false,
    ref: (node: ViewInstance | null) => {
      if (node) fields.current.set(key, node);
      else fields.current.delete(key);
    },
    testID: `setup-field-${key}`,
    onLayout: measure,
  });
  const inputProps = (key: string) => ({
    ref: (node: TextInputInstance | null) => {
      if (node) inputs.current.set(key, node);
      else inputs.current.delete(key);
    },
    testID: `setup-input-${key}`,
    onFocus: () => {
      focused.current = key;
      measure();
    },
    onBlur: () => {
      if (focused.current === key) focused.current = undefined;
    },
  });
  return { viewport, footer, scroll, offset, measure, focus, stopEditing, fieldProps, inputProps };
}
