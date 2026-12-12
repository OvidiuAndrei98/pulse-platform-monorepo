import {
  carouselAxis, carouselCardTap, carouselNeedsSettle, carouselPresentationSpring, carouselRebase,
  carouselReleaseTarget, clampCarousel, MAP_RAIL_SPRING,
} from '@packages/app-core/events/map/carouselGestures';

type AxialDrag = 'vertical' | 'horizontal';
type Motion = { duration: number } | { mass: number; stiffness: number; damping: number; overshootClamping: boolean; velocity?: number };
export type MapCarouselMotionValue = {
  read(): number;
  stop(): void;
  snap(value: number): void;
  animate(destination: number, motion: Motion, onComplete?: () => void): void;
};
type Setup = {
  ids: readonly string[];
  activeIndex: number;
  pinRevision: number;
  stride: number;
  travel: number;
  reduced: boolean;
};
type Drag = { axis: AxialDrag; progress: number; position: number; target: number; destination: number };
export type MapCarouselDisplay = { collapsed: boolean; focal: number; windowIndex: number; destination: number };

// The iOS carousel uses RN's responder and Animated JS clocks. Keep the
// gesture and selection state out of render and expose only discrete changes.
export function createMapCarouselResponder(
  initial: Setup,
  initiallyCollapsed: boolean,
  morph: MapCarouselMotionValue,
  rail: MapCarouselMotionValue,
  notify: { display(value: MapCarouselDisplay): void; idle?():void; collapse(value: boolean): void; closed?(revision:number):void; select(id: string): void },
) {
  let live = false, setup = initial;
  let target = Number(!initiallyCollapsed), positionToken = 0, morphToken = 0, localSelection: string | undefined, drag: Drag | undefined;
  let railMoving=false, morphMoving=false;
  const moving=()=>Boolean(drag || railMoving || morphMoving);
  const publishIdle=()=>{if(live && !moving())notify.idle?.();};
  let shown: MapCarouselDisplay = {
    collapsed: initiallyCollapsed, focal: initial.activeIndex, windowIndex: initial.activeIndex, destination: initial.activeIndex,
  };
  const indexInRange = (index: number) => clampCarousel(index, 0, Math.max(0, setup.ids.length - 1));
  const publish = (next: Partial<MapCarouselDisplay>) => {
    const updated = { ...shown, ...next };
    if (updated.collapsed === shown.collapsed && updated.focal === shown.focal
      && updated.windowIndex === shown.windowIndex && updated.destination === shown.destination) return;
    shown = updated;
    if (live) notify.display(shown);
  };
  const setTarget = (next: number, velocity?: number) => {
    if (next !== target) {
      target = next;
      publish({ collapsed: next === 0 });
      notify.collapse(next === 0);
    }
    const token=++morphToken, revision=setup.pinRevision;
    morphMoving=true;
    const complete=()=>{
      if(!live || token!==morphToken)return;
      morphMoving=false;
      if(next===0 && target===0 && setup.pinRevision===revision)notify.closed?.(revision);
      publishIdle();
    };
    if (!carouselNeedsSettle(morph.read(), next)) {morph.snap(next);complete();}
    else morph.animate(next, setup.reduced ? { duration: 85 } : {
      ...carouselPresentationSpring(next, velocity), overshootClamping: next === 0,
    },complete);
  };
  const settleRail = (index: number, velocity = 0, select = false) => {
    const token = ++positionToken;
    const id = setup.ids[index];
    if (!id) return;
    railMoving=true;
    publish({ destination: index });
    const complete = () => {
      if (!live || token !== positionToken || setup.ids[index] !== id) return;
      railMoving=false;
      publish({ focal: index, windowIndex: index });
      publishIdle();
    };
    if (setup.reduced || !carouselNeedsSettle(rail.read(), index)) {
      rail.snap(index);
      complete();
    } else rail.animate(index, { ...MAP_RAIL_SPRING, velocity }, complete);
    // A confirmed swipe owns the new pin immediately. A spring finishing
    // later must not move the camera a second time or restore a superseded pin.
    if (select && id !== (localSelection ?? setup.ids[setup.activeIndex])) {
      localSelection = id;
      notify.select(id);
    }
  };
  const snapRail = (index: number) => {
    positionToken++;railMoving=false;
    rail.snap(index);
    publish({ focal: index, windowIndex: index, destination: index });
  };
  const open = (velocity?: number) => {
    const index = localSelection === undefined ? setup.activeIndex : setup.ids.indexOf(localSelection);
    const selected = index === -1 ? setup.activeIndex : index;
    if (morph.read() <= .04) snapRail(selected);
    else if (shown.destination !== selected) settleRail(selected);
    setTarget(1, velocity);
  };
  const canOpenCard = () => live && !drag && target === 1 && morph.read() >= .9;
  return {
    moving,
    activate() { live = true; },
    dispose() {
      live = false;railMoving=false;morphMoving=false;
      drag = undefined;
      positionToken++;
      morph.stop();
      rail.stop();
    },
    sync(next: Setup) {
      const previous = setup;
      setup = next;
      const pin = next.pinRevision !== previous.pinRevision;
      const changed = next.ids.length !== previous.ids.length || next.ids.some((id, i) => previous.ids[i] !== id);
      const acknowledged = localSelection !== undefined && next.ids[next.activeIndex] === localSelection;
      // React may acknowledge the first of two fast swipes before the last
      // one. Only the matching acknowledgement or an explicit pin can win.
      if (!pin && !changed && localSelection !== undefined && !acknowledged) return;
      if (pin || changed || acknowledged) localSelection = undefined;
      if (!live || !next.ids[next.activeIndex] || (!pin && !changed && next.activeIndex === previous.activeIndex)) return;
      if (acknowledged && !pin && !changed) return;
      const vertical=drag?.axis==='vertical';
      if (pin || changed || drag?.axis === 'horizontal') drag = undefined;
      if (changed) {
        positionToken++;
        rail.snap(carouselRebase(rail.read(), previous.ids, next.ids, next.activeIndex));
        publish({ focal: indexInRange(Math.round(rail.read())), windowIndex: indexInRange(Math.round(rail.read())), destination: next.activeIndex });
      }
      if (pin && morph.read() <= .04) {
        snapRail(next.activeIndex);
        setTarget(1);
      } else {
        if (changed || shown.destination !== next.activeIndex) {
          if (target === 0 && !pin) snapRail(next.activeIndex);
          else settleRail(next.activeIndex);
        }
        if (pin) setTarget(1);
        else if(changed && vertical)setTarget(target,0);
      }
    },
    followRail(position: number) {
      if (!live || !Number.isFinite(position)) return;
      const index = indexInRange(Math.round(position));
      if (Math.abs(index - shown.windowIndex) > 1) publish({ windowIndex: index });
    },
    claim(dx: number, dy: number, touches: number): AxialDrag | undefined {
      if (!live || touches !== 1 || !Number.isFinite(dx) || !Number.isFinite(dy) || Math.hypot(dx, dy) < 8) return;
      const direction = carouselAxis(dx, dy, target === 1 && morph.read() >= .985 && setup.ids.length > 1);
      return direction === 'ignored' ? undefined : direction;
    },
    begin(axis: AxialDrag) {
      if (!live) return;
      drag = { axis, progress: morph.read(), position: rail.read(), target, destination: shown.destination };
      if (axis === 'vertical') {
        morphToken++;morphMoving=false;morph.stop();
        publish({ focal: shown.destination });
      } else {
        positionToken++;railMoving=false;
        rail.stop();
      }
    },
    drag(dx: number, dy: number) {
      if (!drag || !Number.isFinite(dx) || !Number.isFinite(dy)) return;
      if (drag.axis === 'vertical') morph.snap(clampCarousel(drag.progress - dy / setup.travel, 0, 1));
      else {
        const page = indexInRange(Math.round(drag.position));
        rail.snap(clampCarousel(drag.position - dx / setup.stride, Math.max(0, page - 1), indexInRange(page + 1)));
      }
    },
    finish(vx: number, vy: number, cancelled: boolean) {
      const origin = drag;
      drag = undefined;
      if (!live || !origin) return;
      if (origin.axis === 'horizontal') {
        if (cancelled) { settleRail(origin.destination); return; }
        const velocity = Number.isFinite(vx) ? clampCarousel(-vx / setup.stride, -5, 5) : 0;
        const page = indexInRange(Math.round(origin.position));
        const next = Math.round(rail.read() + velocity * .12);
        settleRail(clampCarousel(next, Math.max(0, page - 1), indexInRange(page + 1)), velocity, true);
      } else {
        const velocity = !cancelled && Number.isFinite(vy) ? -vy / setup.travel : 0;
        const next = cancelled ? origin.target : carouselReleaseTarget(origin, morph.read(), velocity, setup.travel);
        if (next === 1) open(velocity);
        else setTarget(next, velocity);
      }
    },
    show() { if (live && target === 0 && !drag) open(); },
    hide() { if (live && target === 1 && !drag) setTarget(0); },
    step(delta: number) {
      const index = indexInRange(setup.activeIndex + delta);
      if (live && target === 1 && !drag && index !== setup.activeIndex) settleRail(index, 0, true);
    },
    canOpenCard,
    tapCard(id: string) {
      if (!canOpenCard()) return false;
      const index = setup.ids.indexOf(id);
      if (index < 0) return false;
      const action = carouselCardTap(index, rail.read(), shown.destination);
      if (action === 'select') settleRail(index, 0, true);
      return action === 'open';
    },
  };
}
