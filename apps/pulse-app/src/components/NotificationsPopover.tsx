"use client";

import { routeForPlatform } from "@/lib/native/navigation";
import { useBackLayer } from "@/lib/navigation/useBackLayer";
import { RequestError } from "@/components/ui/RequestFeedback";

import { AnimatePresence, motion } from "framer-motion";
import {
  Bell,
  Calendar,
  Heart,
  MessageCircle,
  Sparkles,
  ShieldAlert,
  Ticket,
  UserPlus,
  UsersRound,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { User, type AppNotification } from "@/core/DataProvider";
import { useDataProvider } from "@/core/DataProviderContext";
import { manageLink } from "@/features/studio/edition";
import { venueDestination, isEventChange, notificationText, formatNotificationTime } from "@packages/app-core/notifications/content";
import { formatEventDateShort } from "@/features/events/dateFormat";
import { useTranslation } from "react-i18next";
import { startVisiblePolling } from "@/lib/visiblePolling";

export function NotificationsPopover() {
  const { user } = useDataProvider();
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const { notifications, notificationsLoading, notificationsError, refresh, unreadCount, markRead } =
    User.useNotifications(user);
  const [open, setOpen] = useState(false);
  useBackLayer(open, () => setOpen(false));
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!user) return;
    return startVisiblePolling(refresh, 30_000);
  }, [user?.properties.id, refresh]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) =>
      event.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onClick = (event: MouseEvent | TouchEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onClick);
    document.addEventListener("touchstart", onClick);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("touchstart", onClick);
    };
  }, [open]);

  const openNotification = (notification: AppNotification) => {
    if (!notification.isRead) markRead(notification);
    if (isEventChange(notification.type) && !notification.eventId) return;
    setOpen(false);
    if (notification.type === "venue_update") {
      window.dispatchEvent(new Event("spottr:layer-navigation"));
      const target = venueDestination(notification);
      if (target.kind === "edition") router.push(manageLink(target.eventId, "studio-events"));
      else {
        const query = new URLSearchParams();
        for (const [key, value] of Object.entries(target.params)) if (value) query.set(key, value);
        router.push("/clubs?" + query);
      }
      return;
    }
    if(notification.type.startsWith('friend_group_')){
      window.dispatchEvent(new Event('spottr:layer-navigation'));
      router.push(notification.groupId?'/groups/'+notification.groupId+(notification.outingPlanId?'/outings/'+notification.outingPlanId:''):'/friends');return;
    }
    if(notification.type.startsWith('safety_')){router.push('/friends');return;}
    if(notification.type.startsWith('outing_plan_')||notification.type==='ticket_transfer'){
      window.dispatchEvent(new Event('spottr:layer-navigation'));router.push(notification.type==='ticket_transfer'?'/ticket-transfers':'/outings');return;
    }
    if (notification.type === "ticket_purchased") {
      window.dispatchEvent(new Event("spottr:layer-navigation"));
      router.push(routeForPlatform("/users/me/tickets"));
      return;
    }
    if (notification.eventId) {
      window.dispatchEvent(new Event("spottr:layer-navigation"));
      router.push(routeForPlatform(`/events/${notification.eventId}`));
    } else if (notification.actorId) {
      window.dispatchEvent(new Event("spottr:layer-navigation"));
      router.push(routeForPlatform(`/users/${notification.actorId}`));
    }
  };

  return (
    <div ref={wrapperRef} className="inline-flex items-center justify-center">
      <AnimatePresence mode="popLayout">
        {!open && (
          <motion.button
            key="bell"
            layoutId="notif-morph"
            type="button"
            data-testid="home-notifications"
            aria-label={t("notifications.title")}
            onClick={() => { setOpen(true); void refresh(); }}
            className="relative grid h-10 w-10 place-items-center overflow-hidden rounded-full border border-white/15 bg-white/[0.06] text-foreground transform-gpu"
            transition={{ type: "spring", stiffness: 260, damping: 28 }}
          >
            <motion.span
              layoutId="notif-morph-inner"
              className="relative grid place-items-center"
            >
              <Bell className="h-4 w-4" strokeWidth={2.2} />
              {unreadCount > 0 && (
                <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-primary" />
              )}
            </motion.span>
          </motion.button>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {open && (
          <motion.div
            key="panel"
            layoutId="notif-morph"
            className="absolute right-0 top-0 z-[100] w-[min(20rem,calc(100vw-2.5rem))] origin-top-right overflow-hidden rounded-[26px] border border-white/20 bg-[#141414]/95 text-foreground md:bg-[#141414]/85 md:backdrop-blur-xl transform-gpu"
            transition={{ type: "spring", stiffness: 220, damping: 26 }}
          >
            {/* Sheen effect */}
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 bg-gradient-to-b from-white/[0.06] to-transparent"
            />

            <div className="relative flex items-center justify-between px-5 pt-4">
              <motion.div
                layoutId="notif-morph-inner"
                className="flex items-center gap-2"
              >
                <Bell className="h-4 w-4 text-primary" strokeWidth={2.2} />
                <span className="text-sm font-semibold">
                  {t("notifications.title")}
                </span>
              </motion.div>
              <button
                type="button"
                aria-label={t("notifications.close")}
                onClick={() => setOpen(false)}
                className="grid h-8 w-8 place-items-center rounded-full border border-white/15 bg-white/5 transition-transform active:scale-95"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <motion.ul
              data-testid="notifications-list"
              initial="hidden"
              animate="show"
              exit="hidden"
              variants={{
                hidden: {},
                show: {
                  transition: { staggerChildren: 0.04, delayChildren: 0.12 },
                },
              }}
              className="relative mt-3 max-h-[60vh] space-y-1 overflow-y-auto px-2 pb-3"
            >
              {notificationsLoading ? (
                <li className="space-y-2 px-3 py-3">
                  <div className="h-10 animate-pulse rounded-2xl bg-white/5" />
                  <div className="h-10 animate-pulse rounded-2xl bg-white/5" />
                </li>
              ) : notificationsError ? (
                <li><RequestError onRetry={() => void refresh()} /></li>
              ) : notifications.length === 0 ? (
                <li className="px-3 py-8 text-center text-xs text-muted-foreground">
                  {t("notifications.empty")}
                </li>
              ) : (
                notifications.map((notification) => {
                  const content = notificationText(notification, t, i18n.language);
                  return (
                  <motion.li
                    key={notification.id}
                    variants={{
                      hidden: { opacity: 0, y: 8 },
                      show: { opacity: 1, y: 0 },
                    }}
                  >
                    <button type="button" data-testid={'notification-' + notification.id} onClick={() => openNotification(notification)} className={`flex w-full gap-3 rounded-2xl px-3 py-3 text-left transition-colors duration-150 hover:bg-white/5 ${notification.isRead ? "" : "bg-primary/[0.05]"}`}>
                    <NotificationIcon notification={notification} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        {content.title && <p className="min-w-0 break-words text-sm font-medium">{content.title}</p>}
                        <span className="shrink-0 text-[11px] text-muted-foreground">
                          {formatNotificationTime(notification.activityAt ?? notification.createdAt, t, formatEventDateShort)}
                        </span>
                      </div>
                      <p className="mt-0.5 whitespace-pre-line break-words text-xs text-muted-foreground">
                        {content.body}
                      </p>
                    </div>
                    {notification.eventImageUrl && ['friend_event_tickets', 'organizer_event'].includes(notification.type) &&
                      <img src={notification.eventImageUrl} alt="" className="h-10 w-8 shrink-0 rounded-lg object-cover" />}
                    {!notification.isRead && (
                      <span aria-label={t("notifications.unreadItem")} className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                    )}
                    </button>
                  </motion.li>
                )})
              )}
            </motion.ul>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function NotificationIcon({ notification }: { notification: AppNotification }) {
  const [unavailableCover, setUnavailableCover] = useState<string>();
  const cover = notification.eventImageUrl;
  if (isEventChange(notification.type) && cover && cover !== unavailableCover) {
    return <img src={cover} alt="" className="mt-0.5 h-8 w-8 shrink-0 rounded-lg object-cover" onError={() => setUnavailableCover(cover)} />;
  }
  if (notification.type === "friend_event_tickets" && notification.friends?.length) {
    const people = notification.friends.slice(0, 2);
    return <span className="relative mt-0.5 h-8 w-8 shrink-0" aria-hidden>
      {people.map((person, index) => <span key={person.id} className={`absolute grid place-items-center overflow-hidden rounded-full border border-background bg-muted text-xs font-semibold ${people.length === 1 ? "inset-0" : index ? "bottom-0 right-0 h-5 w-5" : "left-0 top-0 h-5 w-5"}`}>
        {person.avatarUrl ? <img src={person.avatarUrl} alt="" className="h-full w-full object-cover" /> : person.username.slice(0, 1).toUpperCase()}
      </span>)}
    </span>;
  }
  if (notification.actorAvatarUrl) {
    return (
      <div className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-full border border-primary/30 bg-primary/10">
        <img
          src={notification.actorAvatarUrl}
          alt=""
          className="h-full w-full object-cover"
        />
      </div>
    );
  }

  const Icon =
    notification.type.startsWith("friend_group_")
      ? UsersRound
      : ['ticket_purchased','ticket_program_changed','order_program_changed'].includes(notification.type)
      ? Ticket
      : notification.type === "organizer_event"
        ? Calendar
        : notification.type === "friend_request"
          ? UserPlus
          : notification.type === "friend_accepted"
            ? UsersRound
            : notification.type === "saved_event"
              ? Heart
              : notification.type === "message"
                ? MessageCircle
                : Sparkles;
  return (
    <div className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full border border-primary/30 bg-primary/10">
      <Icon className="h-4 w-4 text-primary" />
    </div>
  );
}
