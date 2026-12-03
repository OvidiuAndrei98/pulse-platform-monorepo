import { carouselAxis } from '@packages/app-core/events/map/carouselGestures';

type Snapshot = { target: number; progress: number; position: number; horizontal: boolean; command?: number };
type Axis = ReturnType<typeof carouselAxis>;
type Start = Snapshot & { axis: Axis };

export type MapCarouselPointerCallbacks = {
  read: () => Snapshot;
  start: (drag: Start) => void;
  move: (drag: Start, dx: number, dy: number) => void;
  finish: (drag: Start, vx: number, vy: number, cancelled: boolean) => void;
};

/** Owns one pointer once it moves 8px. Shared by React DOM and React Native Web. */
export function attachMapCarouselPointer(node: HTMLElement, current: () => MapCarouselPointerCallbacks) {
  let pointer: { id: number; x: number; y: number; lastX: number; lastY: number; time: number; vx: number; vy: number; drag?: Start } | null = null;
  let blockClick = false;

  function down(event: PointerEvent) {
    if (!event.isPrimary || event.button !== 0 || !(event.target instanceof Element) || !event.target.closest('button,[role="button"]')) return;
    blockClick = false;
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, lastX: event.clientX, lastY: event.clientY, time: event.timeStamp, vx: 0, vy: 0 };
  }

  function move(event: PointerEvent) {
    if (!pointer || pointer.id !== event.pointerId) return;
    const dx = event.clientX - pointer.x;
    const dy = event.clientY - pointer.y;
    const elapsed = Math.max(8, event.timeStamp - pointer.time);
    pointer.vx = (event.clientX - pointer.lastX) / elapsed * 1000;
    pointer.vy = (event.clientY - pointer.lastY) / elapsed * 1000;
    pointer.lastX = event.clientX;
    pointer.lastY = event.clientY;
    pointer.time = event.timeStamp;
    if (!pointer.drag) {
      if (Math.hypot(dx, dy) < 8) return;
      const snapshot = current().read();
      pointer.drag = { ...snapshot, axis: carouselAxis(dx, dy, snapshot.horizontal) };
      blockClick = true;
      node.setPointerCapture(event.pointerId);
      current().start(pointer.drag);
    }
    if (pointer.drag.command === current().read().command) current().move(pointer.drag, dx, dy);
  }

  function finish(event: PointerEvent, cancelled: boolean) {
    if (!pointer || pointer.id !== event.pointerId) return;
    const { drag, time, vx, vy } = pointer;
    pointer = null;
    if (node.hasPointerCapture(event.pointerId)) node.releasePointerCapture(event.pointerId);
    if (drag && drag.command === current().read().command) {
      const recent = !cancelled && event.timeStamp - time < 75;
      current().finish(drag, recent ? vx : 0, recent ? vy : 0, cancelled);
    }
  }

  const up = (event: PointerEvent) => finish(event, false);
  const cancel = (event: PointerEvent) => finish(event, true);
  const lostCapture = (event: PointerEvent) => { if (event.target === node) cancel(event); };
  const click = (event: MouseEvent) => {
    if (blockClick && event.detail > 0) {
      event.stopPropagation();
      event.preventDefault();
      blockClick = false;
    }
  };
  node.addEventListener('pointerdown', down);
  node.addEventListener('pointermove', move);
  node.addEventListener('pointerup', up);
  node.addEventListener('pointercancel', cancel);
  node.addEventListener('lostpointercapture', lostCapture);
  node.addEventListener('click', click, true);
  return () => {
    const pointerId = pointer?.id;
    pointer = null;
    node.removeEventListener('pointerdown', down);
    node.removeEventListener('pointermove', move);
    node.removeEventListener('pointerup', up);
    node.removeEventListener('pointercancel', cancel);
    node.removeEventListener('lostpointercapture', lostCapture);
    node.removeEventListener('click', click, true);
    if (pointerId !== undefined && node.hasPointerCapture(pointerId)) node.releasePointerCapture(pointerId);
  };
}
