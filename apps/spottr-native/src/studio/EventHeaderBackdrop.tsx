import type React from "react";
import type { ViewStyle } from "react-native";
import Animated from "react-native-reanimated";
import type { BlurTargetView } from "expo-blur";

type Props = { target: React.RefObject<React.ComponentRef<typeof BlurTargetView> | null>; matte: boolean; style: React.ComponentProps<typeof Animated.View>["style"] };
// Keep the CSS backdrop and its alpha mask on the same compositing layer.
export function EventHeaderBackdrop({ matte, style }: Props) {
  return <Animated.View testID="studio-header-backdrop" pointerEvents="none" style={[style, surface, !matte && blur]} />;
}

const surface = {
  backgroundImage: "linear-gradient(#09090bf5 10%,#09090bd4 46%,#09090b75 79%,transparent)",
  maskImage: "linear-gradient(black 66%,transparent)",
  WebkitMaskImage: "linear-gradient(black 66%,transparent)",
} as ViewStyle;
const blur = { backdropFilter: "blur(12.5px) saturate(135%)", WebkitBackdropFilter: "blur(12.5px) saturate(135%)" } as ViewStyle;
