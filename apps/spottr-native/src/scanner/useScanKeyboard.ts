import { useCallback, useEffect, useRef, useState } from "react";
import { Keyboard, Platform, type TextInputInstance, type TextInputProps } from "react-native";

// The manual field can hold a valid credential. Dismissing its keyboard is never admission.
export function useScanKeyboard() {
  const ref = useRef<TextInputInstance>(null);
  const [typing, setTyping] = useState(false);
  const dismiss = useCallback(() => {
    ref.current?.blur();
    Keyboard.dismiss();
    setTyping(false);
  }, []);
  useEffect(() => {
    if (!typing || Platform.OS === "web") return;
    // Android can dismiss its IME with system Back without blurring the input.
    const hide = Keyboard.addListener("keyboardDidHide", () => ref.current?.blur());
    return () => hide.remove();
  }, [typing]);
  const inputProps: TextInputProps = {
    onFocus: () => setTyping(true),
    onBlur: () => setTyping(false),
    returnKeyType: "done",
    onSubmitEditing: dismiss,
    onKeyPress: event => { if (event.nativeEvent.key === "Escape") dismiss(); },
  };
  return { ref, inputProps, typing, dismiss };
}
