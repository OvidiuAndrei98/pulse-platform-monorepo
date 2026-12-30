"use client";

import { LiveIndicator } from "@/components/ui/LiveIndicator";
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { animate, motion, useMotionValue } from "framer-motion";
import {
  Calendar,
  Bookmark,
  Check,
  Share2,
  Ticket as TicketIcon,
} from "lucide-react";
import Image from "next/image";
import { useNavigationState } from "@/lib/navigation/useNavigationState";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import { externalHistoryState, isClientRoute, LAYER } from "@/lib/navigation/state";
import { dismissEventHistory } from "@/lib/navigation/dismissEventHistory";
import { usePathname, useRouter } from "next/navigation";
import { Event, User } from "@/core/DataProvider";
import { useDataProvider } from "@/core/DataProviderContext";
import { EventSocialProof } from "@/components/EventSocialProof";
import { SuggestOutingLink } from '@/features/outings/SuggestOutingLink';
import { EventAttendees } from "@/components/social/EventAttendees";
import { EventLineup } from "@/features/events/lineup/EventLineup";
import { EventOrganizerProfile } from "@/components/EventOrganizerProfile";
import { EventOrganizerUpdates } from "@/components/EventOrganizerUpdates";
import {
  formatRon,
} from "@packages/app-core/events/serviceFee";
import { formatEventDateTime } from "@/features/events/dateFormat";
import { EventProgramDetails } from "@/components/EventProgramDetails";
import { useTranslation } from "react-i18next";
import { shareEvent } from "@/lib/native/share";
import { routeForPlatform } from "@/lib/native/navigation";
import { Drawer, DrawerContent, DrawerHandleOverlay, DrawerTitle } from "@/components/ui/drawer";
import { useDrawerViewport } from "@/components/ui/useDrawerViewport";
import { toast } from "sonner";
import {
  getTicketAvailability,
  isTicketSelectionAvailable,
  TicketTypeSelector,
} from "@/features/checkout/TicketTypeSelector";
import {retainAvailableTickets,ticketSelectionMode} from '@packages/app-core/checkout/ticketAvailability';
import { TicketCheckoutDrawer } from "@/features/checkout/TicketCheckoutDrawer";
import { checkoutTotals } from "@packages/app-core/checkout/totals";
import { useTicketAccess } from "@/features/checkout/useTicketAccess";
import { bookFreeTicket } from "@/features/checkout/freeBooking";
import { ApiError } from "@packages/api-client/client";
import {ActionButton as UIActionButton} from '@/components/ui/ActionButton';

interface EventDetailsContextType {
  open: (event: Event) => void;
  close: () => void;
  selectedEvent: Event | null;
}

const EventDetailsContext = createContext<EventDetailsContextType | undefined>(
  undefined,
);

export function EventDetailsProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const [selectedEvent, setSelectedEvent] = useState<Event | null>(null);
  const [loadState, setLoadState] = useState<"idle" | "loading" | "error">("idle");
  const [attempt, setAttempt] = useState(0);
  const knownEvents = useRef(new Map<string, Event>());
  const closingEvent = useRef<string | null>(null);
  const pathname = usePathname();
  const router = useRouter();
  const open = (event: Event) => {
    closingEvent.current = null;
    knownEvents.current.set(event.id, event);
    const refreshLiveAvailability = () => {
      // Event lists are display-cacheable, but ticket availability is not.
      void User.getPublicEventById(event.id).then((freshEvent) => {
        knownEvents.current.set(event.id, freshEvent);
        setSelectedEvent((current) => current?.id === event.id ? freshEvent : current);
      }).catch(() => undefined);
    };
    const url = new URL(window.location.href);
    if (url.searchParams.get("eventId") === event.id) {
      setSelectedEvent(event);
      refreshLiveAvailability();
      return;
    }
    url.searchParams.set("eventId", event.id);
    window.history.pushState(externalHistoryState({ __spottrEvent: true, [LAYER]: undefined }), "", url);
    setSelectedEvent(event);
    refreshLiveAvailability();
  };
  const close = () => {
    const eventId = new URLSearchParams(window.location.search).get("eventId");
    if (eventId && closingEvent.current === eventId) return;
    closingEvent.current = eventId;
    setLoadState("idle");
    setSelectedEvent(null);
    dismissEventHistory();
  };
  const openOrganizerProfile = (organizerId: string, returnTo: string) => {
    setSelectedEvent(null);
    router.push(routeForPlatform('/users/' + organizerId + '?returnTo=' + encodeURIComponent(returnTo)));
  };
  useEffect(() => {
    let request = 0;
    const restore = () => {
      const current = ++request;
      const eventId = isClientRoute(window.location.pathname)
        && !window.location.pathname.startsWith("/auth")
        && window.location.pathname !== "/events/mobile/group"
        ? new URLSearchParams(window.location.search).get("eventId") : null;
      if (eventId && closingEvent.current === eventId) return;
      closingEvent.current = null;
      if (!eventId) { setSelectedEvent(null); setLoadState("idle"); return; }
      const cached = knownEvents.current.get(eventId);
      if (cached) { setSelectedEvent(cached); setLoadState("idle"); return; }
      setSelectedEvent(null);
      setLoadState("loading");
      User.getPublicEventById(eventId).then((event) => {
        if (current === request) {
          knownEvents.current.set(eventId, event);
          setSelectedEvent(event);
          setLoadState("idle");
        }
      }).catch(() => { if (current === request) { setSelectedEvent(null); setLoadState("error"); } });
    };
    restore();
    window.addEventListener("popstate", restore);
    window.addEventListener("spottr:navigation", restore);
    return () => { request++; window.removeEventListener("popstate", restore); window.removeEventListener("spottr:navigation", restore); };
  }, [pathname, attempt]);

  return (
    <EventDetailsContext.Provider value={{ open, close, selectedEvent }}>
      {children}
      <Drawer open={loadState !== "idle"} historyBack={false} onOpenChange={(open) => { if (!open) close(); }}>
        <DrawerContent surfaceVariant="event-details" className="px-5 pb-10">
          <DrawerTitle className="py-4">{t("search.events")}</DrawerTitle>
          {loadState === "loading" ? <RequestProgress className="py-10" /> : <RequestError onRetry={() => setAttempt((value) => value + 1)} />}
          <button type="button" onClick={close} className="mt-4 min-h-11 text-sm text-white/60">{t("common.close")}</button>
        </DrawerContent>
      </Drawer>
      <EventDetailsSheet
        event={selectedEvent}
        onClose={close}
        onOpenOrganizerProfile={openOrganizerProfile}
      />
    </EventDetailsContext.Provider>
  );
}

export function useEventDetails() {
  const context = useContext(EventDetailsContext);
  if (!context) {
    throw new Error("EVENT_DETAILS_PROVIDER_MISSING");
  }
  return context;
}

export interface EventDetailsSheetProps {
  event: Event | null;
  onClose: () => void;
  onOpenOrganizerProfile?: (organizerId: string, returnTo: string) => void;
}

export function EventDetailsSheet({
  event: activeEvent,
  onClose,
  onOpenOrganizerProfile,
}: EventDetailsSheetProps) {
  const { t } = useTranslation();
  const { user } = useDataProvider();
  const router = useRouter();
  const [displayedEvent, setDisplayedEvent] = useState<Event | null>(
    activeEvent,
  );
  const [qty, setQty] = useNavigationState<Record<string, number>>("event-selection:" + (user?.properties.id ?? "guest") + ":" + (displayedEvent?.id ?? "none"), {});
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [checkoutVisited, setCheckoutVisited] = useState(false);
  const [checkoutPreview, setCheckoutPreview] = useState<HTMLElement | null>(null);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const backdropOpacity = useMotionValue(0);
  const [bookingFree, setBookingFree] = useState(false);
  const [checkingAvailability, setCheckingAvailability] = useState(false);
  const mobileSheetRef = useRef<HTMLDivElement>(null);
  const previewHostRef = useRef<HTMLDivElement>(null);
  const [favorited, setFavorited] = useState(false);
  const favoriteLock = useRef(false);
  const [savingFavorite, setSavingFavorite] = useState(false);
  const [shared, setShared] = useState(false);
  const [isDesktop, setIsDesktop] = useState(false);
  const desktopViewportRef = useDrawerViewport(isDesktop && Boolean(displayedEvent), "panel");
  const activeEventRef = useRef(activeEvent);
  activeEventRef.current = activeEvent;
  const availabilityRequestRef = useRef(0);

  const eventOpen = Boolean(activeEvent);
  useEffect(() => {
    const animation = animate(backdropOpacity, eventOpen ? 1 : 0, { duration: 0.25 });
    return () => animation.stop();
  }, [eventOpen, backdropOpacity]);

  useEffect(() => {
    if (!activeEvent || displayedEvent?.id !== activeEvent.id) return;
    // A fresh visit starts with the first (cheapest) ticket, while changes in
    // checkout and returning to the same open sheet keep the user's choice.
    const firstTicket = [...(activeEvent.ticketTypes ?? [])].sort(
      (left, right) => left.priceRon - right.priceRon,
    ).find((ticket) => ticket.groupOffer?.individualSales!==false && getTicketAvailability(ticket, Date.now()) === "available");
    setQty(firstTicket && !activeEvent.externalTicketUrl?.trim() ? { [firstTicket.id]: 1 } : {});
  }, [activeEvent?.id, displayedEvent?.id]);

  useLayoutEffect(() => {
    const host = previewHostRef.current;
    if (!host || !checkoutPreview) return;
    host.append(checkoutPreview);
    return () => checkoutPreview.remove();
  }, [checkoutPreview]);

  useEffect(() => {
    if (checkoutOpen || !checkoutPreview) return;
    const timer = window.setTimeout(() => setCheckoutPreview(null), 550);
    return () => window.clearTimeout(timer);
  }, [checkoutOpen, checkoutPreview]);

  const handleClose = (_clearReturnEvent = true) => {
    if (checkoutBusy || bookingFree || checkingAvailability) return;
    if (isDesktop) { setCheckoutOpen(false); setDisplayedEvent(null); }
    onClose();


  };

  useEffect(() => {
    if (activeEvent) {
      setDisplayedEvent(activeEvent);
      return;
    }

    if (isDesktop) {
      setDisplayedEvent(null);
      return;
    }

    // On mobile, preserve the rendered event until Vaul finishes its exit.
    // Vaul's onAnimationEnd only runs for changes requested inside the drawer,
    // not when navigation sets the controlled open prop to false. Wait for the
    // actual surface animation so those exits also release the body scroll lock.
    let cancelled = false;
    const frame = window.requestAnimationFrame(() => {
      const animations = mobileSheetRef.current?.getAnimations() ?? [];
      void Promise.allSettled(animations.map(animation => animation.finished)).then(() => {
        if (cancelled || activeEventRef.current) return;
        setDisplayedEvent(null);
        setCheckoutOpen(false);
      });
    });
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frame);
    };
  }, [activeEvent, isDesktop]);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(min-width: 768px)");
    const updateViewport = () => setIsDesktop(mediaQuery.matches);

    updateViewport();
    mediaQuery.addEventListener("change", updateViewport);
    return () => mediaQuery.removeEventListener("change", updateViewport);
  }, []);

  useEffect(() => {
    availabilityRequestRef.current += 1;
    setCheckingAvailability(false);
    setBookingFree(false);
    if (activeEvent) {
      setCheckoutOpen(false);
      setCheckoutVisited(false);
      setCheckoutPreview(null);
      setFavorited(Boolean(activeEvent.stats?.isFavorited));
      setShared(false);
    }
    return () => {
      availabilityRequestRef.current += 1;
    };
  }, [activeEvent?.id]);

  useEffect(() => {
    if (!displayedEvent) return;

    const onKey = (e: KeyboardEvent) => e.key === "Escape" && handleClose();
    window.addEventListener("keydown", onKey);

    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [displayedEvent, checkoutBusy, bookingFree, checkingAvailability]);


  const access=useTicketAccess(activeEvent?.id===displayedEvent?.id?displayedEvent:null);
  if (!displayedEvent) return null;

  const event = displayedEvent;

  const sale=access.withOffers(event);
  const ticketTypes = [...(sale.ticketTypes ?? [])].sort(
    (left, right) => Number(!!left.accessPolicy)-Number(!!right.accessPolicy)||left.priceRon - right.priceRon,
  );
  const externalTicketURL = event.externalTicketUrl?.trim() || "";
  const isOwnEvent = user?.properties.id === event.organizerId;
  const isFinished = new Date(event.endTime).getTime() <= Date.now();
  const {count,subtotal:ticketSubtotal,total}=checkoutTotals(sale,qty);
  const isFreeSelection = count === 1 && ticketSubtotal === 0;
  const checkoutLabel = isFinished
    ? t("eventSheet.viewOrganizerEvents")
    : isOwnEvent
      ? t("eventSheet.ownEvent")
      : externalTicketURL
        ? t("eventSheet.externalTickets")
        : checkingAvailability
          ? t("checkout.checkingTicketAvailability")
        : count === 0
          ? t("eventSheet.selectTickets")
          : isFreeSelection
            ? bookingFree
              ? t("checkout.bookingFree")
              : t("checkout.bookFree")
            : t("eventSheet.continue", { count, total: formatRon(total) });

  const handleShare = async () => {
    try {
      await shareEvent(event);
      setShared(true);
      window.setTimeout(() => setShared(false), 1800);
    } catch (error) {
      if ((error as DOMException).name === "AbortError") return;
      toast.error(t("feedback.shareFailed"));
    }
  };

  const toggleFavorite = async () => {
    if (!user || favoriteLock.current) return;
    favoriteLock.current = true;
    setSavingFavorite(true);
    const nextFavorite = !favorited;
    setFavorited(nextFavorite);
    try {
      await user.setEventFavorite(event.id, nextFavorite);
    } catch {
      setFavorited(!nextFavorite);
      toast.error(t("feedback.actionFailed"));
    } finally {
      favoriteLock.current = false;
      setSavingFavorite(false);
    }
  };

  const openCheckout = async () => {
    if (isFinished) return;
    if (isOwnEvent) {
      toast.error(t("eventSheet.ownEvent"));
      return;
    }
    if (externalTicketURL) {
      window.location.assign(externalTicketURL);
      return;
    }
    if (count === 0) return;
    if (checkingAvailability) return;
    const eventID = event.id;
    const selectionSnapshot = { ...qty };
    const requestID = ++availabilityRequestRef.current;
    setCheckingAvailability(true);
    let freshEvent: Event;
    try {
      freshEvent = await User.getPublicEventById(eventID);
      if (
        requestID !== availabilityRequestRef.current ||
        activeEventRef.current?.id !== eventID
      ) return;
      setDisplayedEvent(freshEvent);
    } catch {
      if (requestID !== availabilityRequestRef.current) return;
      toast.error(t("checkout.availabilityCheckFailed"));
      setCheckingAvailability(false);
      return;
    }
    const freshTicketTypes = access.withOffers(freshEvent).ticketTypes ?? [];
    if (Date.parse(freshEvent.endTime)<=Date.now()||!isTicketSelectionAvailable(freshTicketTypes, selectionSnapshot)) {
      setQty(retainAvailableTickets(freshTicketTypes,selectionSnapshot,Date.now()));
      toast.error(t("checkout.selectionUnavailable"));
      setCheckingAvailability(false);
      return;
    }
    const selectionMode=ticketSelectionMode(freshTicketTypes,selectionSnapshot);
    if(selectionMode==='invalid'){setQty({});toast.error(t('checkout.selectionUnavailable'));setCheckingAvailability(false);return;}
    const freshIsFreeSelection = selectionMode==='free';
    if (freshIsFreeSelection) {
      if (!user) {
        setCheckingAvailability(false);
        router.push(`/login?returnTo=${encodeURIComponent(routeForPlatform(`/events/${event.id}`))}`);
        return;
      }
      const selected = freshTicketTypes.find((ticket) => (selectionSnapshot[ticket.id] ?? 0) > 0);
      if (!selected || bookingFree) {
        setCheckingAvailability(false);
        return;
      }
      setBookingFree(true);
      try {
        const result = await bookFreeTicket(eventID, selected.id, access.tokenFor(selected.id));
        if (
          requestID !== availabilityRequestRef.current ||
          activeEventRef.current?.id !== eventID
        ) return;
        toast.success(t(result.alreadyBooked ? "checkout.freeAlreadyBooked" : "checkout.freeBooked"));
        setQty({});
        onClose();
        router.push(routeForPlatform("/users/me/tickets"));
      } catch (error) {
        if (
          requestID !== availabilityRequestRef.current ||
          activeEventRef.current?.id !== eventID
        ) return;
        if (error instanceof ApiError && error.status === 409) {
          setQty({});
          try {
            const refreshedEvent = await User.getPublicEventById(eventID);
            if (
              requestID !== availabilityRequestRef.current ||
              activeEventRef.current?.id !== eventID
            ) return;
            setDisplayedEvent(refreshedEvent);
          } catch {
            // The stale selection stays cleared if the refresh also fails.
          }
        }
        toast.error(error instanceof ApiError ? error.detail || error.title : t("checkout.freeBookingFailed"));
      } finally {
        if (
          requestID === availabilityRequestRef.current &&
          activeEventRef.current?.id === eventID
        ) {
          setBookingFree(false);
          setCheckingAvailability(false);
        }
      }
      return;
    }
    if (!isDesktop && mobileSheetRef.current) {
      // A visual copy preserves the exact image and scroll position during the
      // interactive checkout swipe without keeping Vaul's focus trap active.
      const source = mobileSheetRef.current;
      const preview = source.cloneNode(true) as HTMLElement;
      const originalNodes = source.querySelectorAll("*");
      const previewNodes = preview.querySelectorAll("*");
      originalNodes.forEach((node, index) => {
        previewNodes[index].scrollTop = node.scrollTop;
        previewNodes[index].scrollLeft = node.scrollLeft;
      });
      preview.removeAttribute("data-vaul-drawer");
      preview.removeAttribute("data-drawer-viewport");
      preview.removeAttribute("role");
      preview.removeAttribute("aria-modal");
      preview.querySelectorAll("[id], [data-nav-scroll]").forEach((node) => {
        node.removeAttribute("id");
        node.removeAttribute("data-nav-scroll");
      });
      preview.style.position = "absolute";
      preview.style.transform = "none";
      preview.style.animation = "none";
      preview.style.transition = "none";
      setCheckoutPreview(preview);
    }
    setQty(selectionSnapshot);
    setCheckoutVisited(true);
    setCheckoutOpen(true);
    setCheckingAvailability(false);
  };

  const viewOrganizerEvents = () => {
    handleClose();
    const destination = routeForPlatform(`/users/${event.organizerId}`);
    router.push(destination);
  };

  const viewOrganizerProfile = () => {
    const returnUrl = new URL(window.location.href);
    returnUrl.searchParams.set("eventId", event.id);
    const returnTo = `${returnUrl.pathname}${returnUrl.search}${returnUrl.hash}`;

    if (onOpenOrganizerProfile) {
      onOpenOrganizerProfile(event.organizerId, returnTo);
      return;
    }

    // Keep this event in the current history entry so browser Back restores it.
    window.history.replaceState(window.history.state, "", returnTo);
    handleClose(false);
    window.requestAnimationFrame(() => {
      const destination = routeForPlatform(
        `/users/${event.organizerId}?returnTo=${encodeURIComponent(returnTo)}`,
      );
      router.push(destination);
    });
  };

  const sheetContent = (
    <>
      <div data-nav-scroll={"event-sheet:" + event.id} className="relative z-10 min-h-0 flex-1 overflow-y-auto overscroll-y-none touch-pan-y">
        {/* HEADER CU IMAGINE SI OVERLAY */}
        <div className="relative">
          <div className="relative h-64 w-full overflow-hidden bg-neutral-950 md:h-72">
            {event.bannerUrl && (
              <Image
                src={event.bannerUrl}
                alt={event.title}
                fill
                sizes="(max-width: 768px) 100vw, 672px"
                priority
                className="object-cover"
              />
            )}

            <div className="absolute inset-0 bg-gradient-to-b from-black/40 to-transparent to-black/95" />
            <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/40 to-transparent" />
          </div>

          {/* BADGES (LIVE / DATA / COMPLET) */}
          <div className="absolute left-4 right-4 top-10 md:top-6 flex flex-wrap items-center gap-2 z-10">
            {isFinished ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/45 px-3 py-1 text-[11px] font-medium text-white/80 backdrop-blur-md shadow-lg">
                {t("eventSheet.eventCompleted")}
              </span>
            ) : event.isLive ? (
              <span className="spottr-live-badge relative inline-flex items-center gap-1.5 rounded-full border border-red-500/40 bg-red-500/20 px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-red-400 shadow-lg">
                <LiveIndicator />
                {t("common.liveNow")}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/40 px-3 py-1 text-[11px] font-medium text-white backdrop-blur-md shadow-lg">
                <Calendar className="h-3.5 w-3.5 text-primary" />{" "}
                {formatEventDateTime(event.startTime)}
              </span>
            )}
          </div>

          {/* TITLU + CATEGORIE + ORGANIZATOR MINIMALIST SUB TITLU */}
          <div className="absolute inset-x-0 bottom-0 p-5 md:p-6 z-10">
            <p className="text-xs font-semibold tracking-wider uppercase text-primary">
              {event.category}
            </p>
            <h2 className="mt-1 text-2xl font-bold leading-tight md:text-3xl tracking-tight text-white drop-shadow-sm">
              {event.title}
            </h2>

            {/* ORGANIZATOR INTEGRAT DYNAMIC DIRECT SUB TITLU */}
            <div className="mt-2.5">
              <EventOrganizerProfile
                organizerId={event.organizerId}
                onOpen={viewOrganizerProfile}
              />
            </div>
          </div>
        </div>

        {/* CONTINUT PRINCIPAL */}
        <div className="space-y-6 px-5 pb-8 pt-5 md:px-6">
          {event.venueId && !event.locationDisputed && <a className="inline-flex min-h-11 items-center font-semibold text-primary" href={'/clubs?id='+encodeURIComponent(event.venueId)}>{event.locationName} ↗</a>}
          {event.locationDisputed && <p className="text-white/70">{t("venue.verifying",{defaultValue:"Venue under review"})}</p>}
          <EventSocialProof eventId={event.id} />
          <EventAttendees eventId={event.id} />
          <SuggestOutingLink eventId={event.id} onNavigate={onClose}/>

          {/* DESPRE EVENIMENT (Formatat corect) */}
          <section>
            <h3 className="text-sm font-semibold text-foreground/90">
              {t("eventSheet.about")}
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-zinc-300 whitespace-pre-line">
              {event.description || t("eventSheet.noDescription")}
            </p>
          </section>

          <EventOrganizerUpdates eventId={event.id} />

          {/* LINEUP */}
          <EventLineup artists={event.lineup} />
              <EventProgramDetails event={event}/>

          {/* SECTIUNE BILETE */}
          {!externalTicketURL && (ticketTypes.length > 0 || event.hasLockedTickets) && (
            <section>
              <h3 className="text-sm font-semibold text-foreground/90">
                {t("eventSheet.tickets")}
              </h3>
              <div className="mt-3 space-y-2.5">
                <TicketTypeSelector
                  tickets={ticketTypes}
                  quantities={qty}
                  onChange={setQty}
                  disabled={isFinished || isOwnEvent || checkingAvailability || bookingFree}
                />
                {access.field(isFinished || isOwnEvent || checkingAvailability || bookingFree || checkoutOpen)}
              </div>

              {isFinished && (
                <p className="mt-3 text-xs text-muted-foreground">
                  {t("eventSheet.eventCompleted")}
                </p>
              )}
            </section>
          )}
        </div>
      </div>

      {/* BOTTOM BAR / ACTIONS */}
      <div data-event-sheet-actions className="relative z-10 flex items-center gap-2.5 bg-linear-to-b from-black/10 via-black/70 to-black px-4 pt-3 pb-7">
        {user && (
          <button
            type="button"
            onClick={toggleFavorite}
            disabled={savingFavorite}
            aria-busy={savingFavorite}
            aria-label={
              favorited
                ? t("eventSheet.removeFavorite")
                : t("eventSheet.addFavorite")
            }
            className={`isolate grid h-11 w-11 shrink-0 transform-gpu appearance-none place-items-center overflow-hidden rounded-full border transition-all [-webkit-tap-highlight-color:transparent] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-black active:scale-95 ${
              favorited
                ? "border-primary/40 bg-primary/20 text-primary"
                : "border-white/10 bg-white/5 hover:bg-white/10"
            }`}
          >
            <Bookmark
              className={`h-4 w-4 ${favorited ? "fill-current" : ""}`}
            />
          </button>
        )}
        <button
          type="button"
          onClick={handleShare}
          aria-label={shared ? t("checkout.copiedLink") : t("eventSheet.share")}
          className="isolate grid h-11 w-11 shrink-0 transform-gpu appearance-none place-items-center overflow-hidden rounded-full border border-white/10 bg-white/5 transition-all [-webkit-tap-highlight-color:transparent]  focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-black active:scale-95 hover:bg-white/10"
        >
          {shared ? (
            <Check className="h-4 w-4 text-primary" />
          ) : (
            <Share2 className="h-4 w-4" />
          )}
        </button>
        <UIActionButton
          type="button"
          disabled={
            !isFinished &&
            ((!externalTicketURL && count === 0) || isOwnEvent || bookingFree || checkingAvailability)
          }
          onClick={isFinished ? viewOrganizerEvents : openCheckout}
          className="flex h-11 flex-1 items-center justify-center gap-2 text-sm font-semibold shadow-lg shadow-primary/20 transition-all  hover:opacity-90 disabled:opacity-40 disabled:shadow-none"
        >
          <TicketIcon className="h-4 w-4" />
          {checkoutLabel}
        </UIActionButton>
      </div>
    </>
  );
  const checkoutDrawer = (
    <TicketCheckoutDrawer
      key={event.id}
      event={sale}
      tokenFor={access.tokenFor}
      quantities={qty}
      onQuantitiesChange={setQty}
      open={checkoutOpen}
      historyBack={Boolean(activeEvent)}
      preservePageScroll
      onBusyChange={setCheckoutBusy}
      onEventRefresh={setDisplayedEvent}
      onClose={() => setCheckoutOpen(false)}
    />
  );
  if (!isDesktop) {
    return (
      <>
        {createPortal(
          <motion.div
            data-event-sheet-backdrop
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 z-[98] bg-black/70 backdrop-blur-sm"
            style={{ opacity: backdropOpacity }}
          />,
          document.body,
        )}
        {checkoutPreview && createPortal(
          <div
            ref={previewHostRef}
            aria-hidden="true"
            inert
            className={`pointer-events-none fixed inset-0 ${checkoutOpen ? "z-[101]" : "z-[98]"}`}
          />,
          document.body,
        )}
        <Drawer
          historyBack={false}
          open={Boolean(activeEvent) && !checkoutOpen}
          onOpenChange={(open) => !open && !checkoutOpen && handleClose()}
          onAnimationEnd={(open) => {
            if (!open && !activeEventRef.current) {
              setDisplayedEvent(null);
              setCheckoutOpen(false);
            }
          }}
          modal
          dismissible={!checkoutBusy && !bookingFree && !checkingAvailability}
          repositionInputs={false}
          shouldScaleBackground={false}
          onDrag={(_, progress) => backdropOpacity.set(Math.max(0, 1 - progress))}
          onRelease={(_, open) => { if (open) animate(backdropOpacity, 1, { duration: 0.25 }); }}
          closeThreshold={0.35}
          fixed
        >
          <DrawerContent
            ref={mobileSheetRef}
            surfaceVariant="event-details"
            showHandle={false}
            sideInset
            lockDocument={false}
            // Keep Radix's interaction/scroll handling, but let the persistent
            // backdrop above own the blur across sheet/checkout handoffs.
            overlayProps={{ style: { background: "transparent", backdropFilter: "none", WebkitBackdropFilter: "none" } }}
            inert={checkoutOpen}
            style={{
              animation: activeEvent && checkoutVisited ? "none" : undefined,
              visibility: checkoutOpen ? "hidden" : undefined,
            }}
            className="h-[90svh] max-h-none rounded-t-4xl border-none p-0 touch-none"
          >
            <DrawerTitle className="sr-only">{event.title}</DrawerTitle>

            <DrawerHandleOverlay />

            <div className="flex min-h-0 flex-1 flex-col">
              {sheetContent}
            </div>
          </DrawerContent>
        </Drawer>
        {checkoutDrawer}
      </>
    );
  }

  return (
    <>
      <div
        ref={desktopViewportRef}
        onClick={() => handleClose()}
        className="fixed inset-0 z-[100] hidden items-center justify-center bg-black/70 backdrop-blur-sm md:flex cursor-pointer"
      >
        <motion.div
          initial={{ y: 24, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 24, opacity: 0 }}
          transition={{ type: "spring", damping: 28, stiffness: 260 }}
          onClick={(clickEvent) => clickEvent.stopPropagation()}
          data-sheet-surface="event-details"
          className="relative z-10 flex h-[min(88vh,49rem)] w-[calc(100%-1.5rem)] max-w-2xl flex-col overflow-hidden rounded-[28px] border border-white/10 text-foreground shadow-2xl backdrop-blur-xl cursor-default"
        >
          {sheetContent}
        </motion.div>
      </div>
      {checkoutDrawer}
    </>
  );
}
