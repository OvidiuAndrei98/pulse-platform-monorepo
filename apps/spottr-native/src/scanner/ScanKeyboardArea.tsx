import React from "react";
import { KeyboardGestureArea } from "react-native-keyboard-controller";

// Link the native input for interactive dismissal without adding a visible accessory.
// The keyboard footer alone translates the controls.
export function ScanKeyboardArea({ field, children }: React.PropsWithChildren<{ field: string }>) {
  return (
    <KeyboardGestureArea
      style={{ flex: 1 }}
      textInputNativeID={field}
      interpolator="ios"
      showOnSwipeUp={false}
      offset={0}
    >
      {children}
    </KeyboardGestureArea>
  );
}
