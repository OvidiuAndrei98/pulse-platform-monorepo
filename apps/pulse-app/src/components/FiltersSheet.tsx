"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Drawer, DrawerContent, DrawerTrigger } from "@/components/ui/drawer";
import { ModalFrame } from "@/components/ui/ModalFrame";
import {
  commitDiscoveryFilters, discoveryFilterCount, resetDiscoveryFilters, validDiscoveryDate,
} from "@packages/app-core/events/discoveryFilters";
import type { EventFilters } from "@packages/app-core/events/types";
import { isIPhoneBrowser } from "@packages/app-core/events/map/carouselGestures";
import { continuousCornerPath } from "@packages/app-core/navigation/continuousCornerPath";
import { EventFiltersPanel } from "@/features/events/filters/EventFiltersPanel";
import s from "@/features/events/filters/discoveryFilters.module.css";

export function FiltersSheet({ value, onChange, distanceReady }: {
  value: EventFilters;
  onChange: (value: EventFilters) => void;
  distanceReady: boolean;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState(false);
  const [session, setSession] = useState(0);
  const [desktop, setDesktop] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(min-width: 768px)");
    const update = () => setDesktop(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const committing = useRef(false);
  const shapeObserver = useRef<ResizeObserver | null>(null);
  const measureSurface = useCallback((node: HTMLDivElement | null) => {
    shapeObserver.current?.disconnect();
    shapeObserver.current = null;
    if (!node || !isIPhoneBrowser(navigator.userAgent)) return;
    const updateShape = () => {
      if (node.offsetWidth && node.offsetHeight) {
        // Move the lower corners beyond the visible bottom edge of the sheet.
        node.style.clipPath = `path("${continuousCornerPath(node.offsetWidth, node.offsetHeight + 48, 30)}")`;
      }
    };
    const observer = new ResizeObserver(updateShape);
    observer.observe(node);
    updateShape();
    shapeObserver.current = observer;
  }, []);
  const count = discoveryFilterCount(value, distanceReady && value.distance > 0);
  const changeOpen = (next: boolean) => {
    if (next) {
      committing.current = false;
      setDraft(value);
      setError(false);
      setSession(previous => previous + 1);
    }
    setOpen(next);
  };
  const apply = () => {
    if (committing.current) return;
    if (!validDiscoveryDate(draft)) {
      setError(true);
      return;
    }
    committing.current = true;
    const committed = commitDiscoveryFilters(draft, value);
    if (committed !== value) onChange(committed);
    setOpen(false);
  };
  const trigger =
      <button type="button" data-testid="event-filters" aria-label={t("common.filters")}
        aria-haspopup="dialog" aria-expanded={open} onClick={desktop ? () => changeOpen(true) : undefined}
        className="relative grid h-11 w-11 shrink-0 place-items-center rounded-full border border-white/10 bg-[#121418]/85 text-white/70 shadow-lg hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2">
        <SlidersHorizontal aria-hidden className="h-4 w-4" strokeWidth={2.2} />
        {count > 0 && <span className={s.count} data-testid="applied-filter-count">{count}</span>}
      </button>;
  const panel = <EventFiltersPanel key={session} modal={desktop} filters={draft} onChange={next => { setDraft(next); setError(false); }}
    onClose={() => changeOpen(false)} onReset={() => { setDraft(resetDiscoveryFilters(value)); setError(false); }}
    onApply={apply} distanceReady={distanceReady} error={error} />;
  if (desktop) return <>{trigger}<ModalFrame open={open} onClose={() => changeOpen(false)} sheet
    label={t("filters.title")} testId="discovery-filters-sheet" className={s.modal}>{panel}</ModalFrame></>;
  return <Drawer open={open} onOpenChange={changeOpen} historyBack scrollLockTimeout={150} autoFocus>
    <DrawerTrigger asChild>{trigger}</DrawerTrigger>
    <DrawerContent showHandle={false} aria-modal="true" aria-describedby={undefined} data-testid="discovery-filters-sheet" className={s.sheet}
      ref={measureSurface} overlayProps={{ className: s.backdrop }}>
      {panel}
    </DrawerContent>
  </Drawer>;
}
