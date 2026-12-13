import React, { useEffect } from "react";
import { View, type ViewProps } from "react-native";
import { toggleTouches, useTouches } from "./touchMode";

// Browsers send pointercancel as soon as native scrolling starts. Passive
// touch listeners keep receiving the real finger position during that scroll.
function observeTouches() {
  const dot = document.createElement("div");
  dot.dataset.testid = "dev-touch-point";
  dot.setAttribute("aria-hidden", "true");
  dot.style.cssText = "position:fixed;left:-15px;top:-15px;width:30px;height:30px;border-radius:50%;" +
    "background:white;pointer-events:none;z-index:2147483647;opacity:0;will-change:transform,opacity";
  document.body.appendChild(dot);
  let finger: number | undefined;
  let mouse = false;
  function move({ clientX, clientY }: Touch | MouseEvent) {
    dot.style.transform = "translate3d(" + clientX + "px," + clientY + "px,0)";
  }
  function show(point: Touch | MouseEvent) {
    dot.style.transition = "none";
    move(point);
    dot.style.opacity = "0.48";
  }
  function hide() {
    finger = undefined;
    mouse = false;
    dot.style.transition = "opacity 150ms ease-out";
    dot.style.opacity = "0";
  }
  function touch(event: TouchEvent) {
    const point = event.touches[0];
    if (!point) {
      if (event.type === "touchend" && event.changedTouches[0]) move(event.changedTouches[0]);
      return hide();
    }
    if (finger !== point.identifier) {
      finger = point.identifier;
      show(point);
    } else move(point);
  }
  function pointer(event: PointerEvent) {
    if (event.pointerType === "touch" || finger !== undefined) return;
    if (event.type === "pointerdown") {
      mouse = true;
      show(event);
    } else if (mouse && event.type === "pointermove" && event.buttons) move(event);
    else if (mouse) hide();
  }
  const controller = new AbortController();
  const options = { capture: true, passive: true, signal: controller.signal };
  for (const type of ["touchstart", "touchmove", "touchend", "touchcancel"] as const)
    window.addEventListener(type, touch, options);
  for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel"] as const)
    window.addEventListener(type, pointer, options);
  window.addEventListener("blur", hide, options);
  document.addEventListener("visibilitychange", hide, options);
  return () => { controller.abort(); dot.remove(); };
}

export function TouchSurface(props: ViewProps) {
  const enabled = useTouches();
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (!event.repeat && event.altKey && event.shiftKey && event.code === "KeyT") toggleTouches();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  useEffect(() => enabled ? observeTouches() : undefined, [enabled]);
  return <View {...props} />;
}
