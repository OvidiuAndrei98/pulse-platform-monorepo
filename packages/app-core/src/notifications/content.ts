import type { components } from "@packages/api-client/schema";

type Notification = components["schemas"]["NotificationResponse"];
type NotificationList = components["schemas"]["NotificationListResponse"];
type IncomingRequest = Pick<components["schemas"]["PublicProfileResponse"], 'id' | 'friendRequestId'>;
type Copy = (key: string, values?: Record<string, string | number>) => string;

export async function reconcileFriendRequestNotices(
  inbox: NotificationList,
  loadRequests: () => Promise<readonly IncomingRequest[]>,
): Promise<NotificationList> {
  if (!inbox.items.some(item => item.type === 'friend_request')) return inbox;
  // A sender can have several historical requests. Showing a notice requires
  // the exact pending request ID, even when older inbox responses lack one.
  const requests = await loadRequests().catch(() => []);
  const current = new Map(requests.map(request => [request.id, request.friendRequestId]));
  const latest = new Map<string, Notification>();
  for (const item of inbox.items) {
    if (item.type !== 'friend_request' || !item.actorId || !item.friendRequestId ||
      current.get(item.actorId) !== item.friendRequestId) continue;
    const previous = latest.get(item.actorId);
    const difference = previous ? Date.parse(item.createdAt) - Date.parse(previous.createdAt) : 1;
    if (!previous || difference > 0 || (difference === 0 && item.id > previous.id)) latest.set(item.actorId, item);
  }
  let unreadRemoved = 0;
  const items = inbox.items.filter(item => {
    const visible = item.type !== 'friend_request' || latest.get(item.actorId ?? '')?.id === item.id;
    if (!visible && !item.isRead) unreadRemoved++;
    return visible;
  });
  return items.length === inbox.items.length ? inbox : {...inbox, items, unreadCount: Math.max(0, inbox.unreadCount - unreadRemoved)};
}

export function isEventChange(type: string) {
  return type === 'ticket_program_changed' || type === 'order_program_changed';
}

// Push taps arrive as a notification ID. Only use identifiers returned by
// the authenticated inbox, never URLs or navigation parameters from the push.
export function venueDestination(item: Pick<Notification, 'venueAction'|'venueId'|'venueObjectId'|'eventId'>) {
  const valid = (id?: string): id is string =>
    typeof id === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id);
  const object = valid(item.venueObjectId) ? item.venueObjectId : undefined;
  if (item.venueAction === 'edition' && valid(item.eventId)) {
    return { kind: 'edition', eventId: item.eventId } as const;
  }
  if ((item.venueAction === 'request' || item.venueAction === 'club') && valid(item.venueId)) {
    return { kind: 'clubs', params: { workspace:item.venueId, tool:'requests', object } } as const;
  }
  return { kind:'clubs', params: { inbox:'1', object } } as const;
}

export function notificationText(notification: Notification, t: Copy, language = 'en') {
  if (notification.type === 'venue_update' && notification.venueAction) {
    const ro=language.startsWith('ro');
    const copy={
      claim:['Verifică răspunsul la cererea de club.','Review the response to your club application.'],
      invitation:['Ai o invitație sau o cerere de acces.','You have an invitation or an access request.'],
      request:['O ediție așteaptă confirmarea locației.','An edition needs location confirmation.'],
      edition:['Verifică starea locației în Studio.','Review the location status in Studio.'],
      club:['Verifică activitatea clubului.','Check your club activity.'],
    }[notification.venueAction];
    return {title:ro?'Cluburi':'Clubs',body:copy?.[ro?0:1]??notification.body};
  }
  if (notification.type === 'friend_event_tickets') {
    const [first, second] = notification.friends?.slice(0, 2).map(friend => friend.username.trim()).filter(Boolean) ?? [];
    const count = notification.friendCount ?? 0;
    const event = notification.eventTitle ?? t('notifications.socialEvent');
    const values = {first: first ?? '', second: second ?? '', count, others: count - 2, event};
    const key = count === 1 && first && first.length <= 24 ? 'socialOne'
      : !first || !second || first.length + second.length > 38 ? 'socialTotal'
      : count === 2 ? 'socialTwo' : count === 3 ? 'socialThree' : 'socialMore';
    return {title: '', body: t('notifications.' + key, values)};
  }
  if(notification.type==='friend_group_invite')return {title:t('groups.invited'),body:t('groups.inviteBody',{name:notification.actorUsername||t('notifications.someone')})};
  if(notification.type==='friend_group_outing')return {title:t('groups.propose'),body:t('groups.proposedBody')};
  if(notification.type==='friend_group_message')return {title:t('groups.title'),body:t('groups.messageBody')};
  if(notification.type==='outing_plan_invite')return {title:t('outings.title'),body:t('outings.hint')};
  if(notification.type==='outing_plan_chosen')return {title:t('outings.chosen'),body:t('outings.chosenNotification')};
  if(notification.type==='outing_plan_reopened')return {title:t('outings.plan.planB'),body:t('outings.plan.compare')};
  if(notification.type==='outing_plan_reminder')return {title:t('outings.plan.deadline'),body:t('outings.plan.intro')};
  if(notification.type==='outing_plan_deadline')return {title:t('outings.plan.closed'),body:t('outings.plan.remaining')};
  if(notification.type==='ticket_transfer')return {title:t('outings.transferTitle'),body:t('outings.from',{name:notification.actorUsername||t('notifications.someone')})};
  if (notification.type === "friend_request" || notification.type === "friend_accepted") {
    const kind = notification.type === "friend_request" ? "friendRequest" : "friendAccepted";
    return { title: t(`notifications.${kind}Title`), body: t(`notifications.${kind}Body`, { name: notification.actorUsername || t("notifications.someone") }) };
  }
  if (notification.type === "organizer_event") {
    return {
      title: t("notifications.organizerEventTitle"),
      body: notification.eventTitle
        ? t('notifications.organizerEventNamedBody', {name:notification.actorUsername || 'SPOTTR', event:notification.eventTitle})
        : t("notifications.organizerEventBody", { name: notification.actorUsername || "SPOTTR" }),
    };
  }
  if (notification.type === "staff_access_changed") {
    return { title: t("studioFlow.editor.program"), body: t("notifications.staffAccessChanged") };
  }
  if (isEventChange(notification.type)) {
    const summary = notification.eventChange?.[language.startsWith('ro') ? 'ro' : 'en'];
    return {
      title: notification.eventTitle || t('notifications.programChangedTitle'),
      body: summary || t(notification.eventId ? 'notifications.programChangedLegacyEvent' : 'notifications.programChangedLegacy'),
    };
  }
  if (notification.type === "ticket_purchased") {
    return { title: notification.eventTitle ? t('notifications.ticketPurchasedNamedTitle', {event:notification.eventTitle}) : t("notifications.ticketPurchasedTitle"), body: t("notifications.ticketPurchasedBody") };
  }
  return { title: notification.title, body: notification.body };
}

// The host provides its locale-aware formatter; this shared module has no React
// or browser i18n dependency and can run unchanged in the native application.
export function formatNotificationTime(value: string, t: Copy, formatDate: (value: string) => string, now = Date.now()) {
  const elapsed = Math.max(0, now - new Date(value).getTime());
  const minutes = Math.floor(elapsed / 60000);
  if (minutes < 1) return t("notifications.now");
  if (minutes < 60) return t("notifications.minutes", { count: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t("notifications.hours", { count: hours });
  return formatDate(value);
}
