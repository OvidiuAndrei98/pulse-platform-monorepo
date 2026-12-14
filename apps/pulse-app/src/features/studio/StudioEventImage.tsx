"use client";

import type { ComponentProps } from "react";
import { restoreEventCover, studioEventCover } from "@packages/browser-core/studio/choice";

type Props = Pick<ComponentProps<"img">, "className" | "width" | "height" | "fetchPriority"> & {
  src?: string | null;
};

export function StudioEventImage({ src, ...props }: Props) {
  return <img {...props} alt="" src={studioEventCover(src)} onError={e => restoreEventCover(e.currentTarget)} />;
}
