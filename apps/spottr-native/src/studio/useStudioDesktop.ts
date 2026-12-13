import { useFlowLayout } from "./flowTheme";

// Both tablet and desktop use the wide workspace. Preserve landscape phones.
export function useStudioDesktop() {
  const { wide, width, height } = useFlowLayout();
  return wide && (height >= 540 || width > 960);
}
