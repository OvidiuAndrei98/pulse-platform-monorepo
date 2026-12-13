import { useCallback, useEffect, useRef, useState } from "react";
import { Keyboard, Platform, type TextInputInstance, type TextInputProps } from "react-native";

// The manual field can hold a valid credential. Dismissing its keyboard is never admission.
export function useScanKeyboard() {
  const ref = useRef<TextInputInstance>(null);
  const [typing, setTyping] = useState(false);
  const engaged = useRef(false);
  const finish = useCallback(() => {
    if (!engaged.current) return;
    engaged.current = false;
    setTyping(false);
  }, []);
  const blur = useCallback(() => {
    // Interactive dismissal can lose focus before the keyboard finishes, or reverse.
    if (Platform.OS === "web" || !Keyboard.isVisible()) finish();
  }, [finish]);
  const dismiss = useCallback(() => {
    ref.current?.blur();
    Keyboard.dismiss();
    blur();
  }, [blur]);
  useEffect(() => {
    if (Platform.OS === "web") return;
    // Android can dismiss its IME with system Back without blurring the input.
    const hide = Keyboard.addListener("keyboardDidHide", () => {
      if (!engaged.current) return;
      finish();
      ref.current?.blur();
    });
    return () => hide.remove();
  }, [finish]);
  const inputProps: TextInputProps = {
    onFocus: () => {
      engaged.current = true;
      setTyping(true);
    },
    onBlur: blur,
    returnKeyType: "done",
    onSubmitEditing: dismiss,
    onKeyPress: (event) => {
      if (event.nativeEvent.key === "Escape") dismiss();
    },
  };
  return { ref, inputProps, typing, dismiss, engaged };
}
