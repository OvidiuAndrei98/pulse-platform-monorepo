import type {components} from '@packages/api-client/schema';
import {validCalendarDay} from '../events/discoveryFilters';
import {isOutingId} from '../outings/model';
import type {Copy} from '../i18n/translate';
import {friendsOutingPresentation, groupEventStamp} from './groupPresentation';

export type FriendsOuting = components['schemas']['FriendsOutingSummary'] & {stale?:boolean};
type FriendsOutingPage = components['schemas']['FriendsOutingPage'];
type FriendsAlert = components['schemas']['FriendsOutingAlert'];
type Member = FriendsOuting['members'][number];

// Keep private ticket actions independent of the selected plan and its RSVP.
export function friendsAlerts(alerts: readonly FriendsAlert[] = []) {
  const seen = new Set<string>();
  return alerts.flatMap(alert => {
    const key = [alert.kind, alert.eventId, alert.sessionId].join('/');
    if (seen.has(key)) return [];
    seen.add(key);
    const orders = alert.kind === 'payment';
    const label = orders ? 'groups.friendPayment' : alert.kind === 'replaced' ? 'groups.friendReplaced' : 'groups.friendChanged';
    return [{key, label, orders}];
  });
}

function isAccepted(member: Member) {
  return member?.status === 'accepted' && isOutingId(member.userId) && typeof member.username === 'string'
    && (member.avatarUrl === undefined || typeof member.avatarUrl === 'string');
}

function validConfirmations(item: FriendsOuting) {
  const people = item.confirmedMembers;
  if (people === undefined) return true;
  if (!Array.isArray(people) || people.length !== item.confirmedCount || !people.every(isAccepted)) return false;
  const roster = new Set(item.members.map(person => person.userId));
  return new Set(people.map(person => person.userId)).size === people.length
    && people.every(person => roster.has(person.userId));
}
const stages = ['ongoing', 'upcoming', 'choosing', 'replace_destination'];
const ticketStates = ['unknown','none','processing','offered','valid','used','expired'];
const time = (value: unknown) => typeof value === 'string' && Number.isFinite(Date.parse(value));
function validPreview(event: NonNullable<FriendsOuting['destination']> | undefined) {
  return !!event && typeof event.title === 'string' && time(event.startTime)
    && (event.imageUrl === undefined || typeof event.imageUrl === 'string');
}

export function parseFriendsOutingPage(value: unknown): FriendsOutingPage {
  const page = value as Partial<FriendsOutingPage> | null;
  if (page?.alerts !== undefined && (!Array.isArray(page.alerts) || page.alerts.some(a =>
    !a || !isOutingId(a.groupId) || !isOutingId(a.outingId) || !isOutingId(a.eventId)
    || a.sessionId !== undefined && !isOutingId(a.sessionId) || !['payment','changed','replaced'].includes(a.kind)))) {
    throw new Error('Invalid outing alerts');
  }
  if (page?.serverNow !== undefined && !time(page.serverNow) || page?.nextTransitionAt !== undefined && !time(page.nextTransitionAt)
    || page?.snapshotVersion !== undefined && typeof page.snapshotVersion !== 'string') throw new Error('Invalid outing clock');
  if (!page || typeof page.hasMore !== 'boolean' || !Array.isArray(page.items) || (page.hasMore && !page.items.length)
    || !page.items.every(item => {
      if (!item || !isOutingId(item.groupId) || !isOutingId(item.outingId) || typeof item.groupName !== 'string'
        || !validCalendarDay(item.outingDate) || !time(item.endsAt) || !stages.includes(item.stage)
        || !Array.isArray(item.members) || !item.members.every(isAccepted) || !validConfirmations(item)) return false;
      if ([item.eventId, item.sessionId, item.membershipId].some(id => id !== undefined && !isOutingId(id))
        || [item.startTime, item.decisionAt, item.lastEntryAt].some(at => at !== undefined && !time(at))
        || [item.hasConflict, item.needsReconfirmation].some(flag => flag !== undefined && typeof flag !== 'boolean')
        || [item.eligibleProposalCount, item.historicalProposalCount].some(n => n !== undefined && (!Number.isInteger(n) || n < 0))
        || item.eligibleProposalCount !== undefined && item.historicalProposalCount !== undefined && item.eligibleProposalCount > item.historicalProposalCount) return false;
      if (item.city !== undefined && typeof item.city !== 'string'
        || item.location !== undefined && typeof item.location !== 'string'
        || item.myTicketState !== undefined && !ticketStates.includes(item.myTicketState)
        || item.confirmedCount !== undefined && (!Number.isInteger(item.confirmedCount) || item.confirmedCount < 0 || item.confirmedCount > item.members.length)
        || item.proposalCount !== undefined && (!Number.isInteger(item.proposalCount) || item.proposalCount < 0)) return false;
      if (item.proposals !== undefined && (!Array.isArray(item.proposals)
        || item.proposals.length > Math.min(2, item.eligibleProposalCount ?? item.proposalCount ?? 0)
        || item.stage !== 'choosing' && item.proposals.length > 0
        || !item.proposals.every(validPreview))) return false;
      const event = item.destination;
      return item.stage === 'ongoing' || item.stage === 'upcoming'
        ? !!event && validPreview(event) && Date.parse(event.startTime)<Date.parse(item.endsAt)
          && (!item.startTime || Date.parse(event.startTime) === Date.parse(item.startTime))
          && (!item.destinationStatus || item.destinationStatus === 'valid')
        : event === undefined;
    })) throw new Error('Invalid friends outing summary');
  return page as FriendsOutingPage;
}

export const friendsPromptKey = (userId: string) => 'spottr.friends.propose.v1.' + userId;

type Inbox = {
  groups: components['schemas']['FriendGroup'][];
  hasLoadedList: boolean;
  groupsHasMore?: boolean;
  groupsLoadingMore?: boolean;
  listError: string | null;
};

// A single row on a partial page or during a failed refresh says nothing about
// the number of groups. A pending invite keeps the regular inbox presentation.
export function singleFriendsGroup(inbox: Inbox) {
  return inbox.hasLoadedList && inbox.groupsHasMore === false && !inbox.groupsLoadingMore
    && !inbox.listError && inbox.groups.length === 1 && inbox.groups[0]?.status === 'accepted'
    ? inbox.groups[0] : undefined;
}

function destinationLabel(item: FriendsOuting, fallback: string, copy: Copy) {
  if (item.stage !== 'replace_destination') return fallback.trim() || copy('groups.eventUnavailable');
  if (item.destinationStatus === 'cancelled') return copy('groups.friendCancelled');
  if (item.destinationStatus === 'moved') return copy('groups.friendMoved');
  return copy('groups.eventUnavailable');
}

function highlightAction(item: FriendsOuting, count: number, now: number, copy: Copy) {
  if (item.stale) return copy('groups.detailsLink');
  if (item.stage === 'replace_destination') {
    if (item.destinationStatus === 'moved') return copy('groups.pinChanged');
    return copy(item.destinationStatus === 'cancelled' ? 'groups.detailsLink' : 'groups.pinCheck');
  }
  if (item.destination) return copy(item.needsReconfirmation ? 'groups.changedProgram' : 'groups.detailsLink');
  if (item.decisionAt && Date.parse(item.decisionAt) <= now) return copy('groups.pinClosed');
  if (count === 0) {
    if (item.historicalProposalCount) return copy('groups.pinNoOptions');
    return copy(item.eligibleProposalCount === undefined && item.proposalCount === undefined ? 'groups.detailsLink' : 'groups.proposeEvent');
  }
  if (count === 1) return copy((item.historicalProposalCount ?? 0) > 1 ? 'groups.availableOne' : 'groups.ballotOne');
  return copy('groups.suggestionsCount', {count});
}

export function friendsHighlight(item: FriendsOuting, actor: string, language: string, copy: Copy, now = Date.now()) {
  const content = friendsOutingPresentation(item, actor, language, copy, now);
  const live = !item.stale && item.stage === 'ongoing' && !!item.destination
    && Date.parse(item.destination.startTime) <= now && now < Date.parse(item.endsAt);
  const locale = language.startsWith('ro') ? 'ro-RO' : 'en-GB';
  const timeZone = 'Europe/Bucharest';
  const weekday = new Intl.DateTimeFormat(locale, {weekday:'short', timeZone})
    .format(new Date(item.outingDate + 'T12:00:00Z')).replace(/\.$/u,'').toLocaleUpperCase(locale);
  const day = String(Number(item.outingDate.slice(-2)));
  const venue = [item.location, item.city].filter(Boolean).join(' · ');
  const count = item.stage === 'choosing' ? item.eligibleProposalCount ?? item.proposalCount ?? 0 : 0;
  const stamp = count ? groupEventStamp(item.outingDate + 'T12:00Z', language, now) : undefined;
  let date = stamp ? [stamp.day,stamp.month,stamp.year].filter(Boolean).join('\u00a0') : content.date;
  if (item.stale) date = copy('groups.disconnected');
  else if (live) {
    const end = Date.parse(item.endsAt);
    const longEvent = end - Date.parse(item.destination!.startTime) >= 86400000;
    const time = new Intl.DateTimeFormat(locale, {timeZone, hour:'2-digit', minute:'2-digit', hourCycle:'h23',
      ...(longEvent ? {day:'numeric', month:'short'} : {})}).format(end);
    date = copy(item.lastEntryAt && Date.parse(item.lastEntryAt) <= now ? 'groups.liveClosed' : 'groups.liveUntil', {time});
  }
  const access = item.destination && !item.stale ? item.myTicketState : undefined;
  const ticket = access === 'valid' ? copy('friendsHub.haveTicket') : access === 'offered' ? copy('groups.friendOffer') : '';
  const participants = item.confirmedCount ? copy(item.confirmedCount === 1 ? 'friendsHub.oneComing' : 'groups.comingCount', {count:item.confirmedCount}) : '';
  // The count is authoritative, even with missing posters or a pre-preview server.
  const covers = item.destination ? [item.destination.imageUrl]
    : Array.from({length:Math.min(count, 2)}, (_, i) => item.proposals?.[i]?.imageUrl);
  const groupLine = item.destination ? [participants,content.group].filter(Boolean).join(' · ')
    : [content.group,date,!count && item.city].filter(Boolean).join(' · ');
  const singleTitle = count === 1 ? item.proposals?.[0]?.title : undefined;
  const title = item.stage !== 'choosing' ? destinationLabel(item, content.title, copy)
    : singleTitle?.trim() || copy(count ? 'groups.ballotTitle' : 'groups.whereNext');
  const action = highlightAction(item, count, now, copy);
  // A group member is not necessarily a confirmed attendee. Older responses
  // without this projection can still provide the verified total as text.
  const members = item.confirmedMembers ?? [];
  const others = members.filter(person => person.userId !== actor);
  const avatars = (others.length ? others : members).slice(0,3);
  const conflict = item.hasConflict && !item.stale ? copy('groups.friendConflict') : '';
  const canCompare = count > 1 && !item.stale && (!item.decisionAt || Date.parse(item.decisionAt) > now);
  const propose = item.stage === 'choosing' && !item.stale && !item.historicalProposalCount
    && (item.eligibleProposalCount ?? item.proposalCount) === 0 && (!item.decisionAt || Date.parse(item.decisionAt) > now);
  const label = [title,item.destination && date,item.destination && venue,groupLine,ticket,conflict,
    canCompare ? copy('friendsHub.compareIdeas',{count}) : action].filter(Boolean).join(', ');
  return {...content, title, action, day, weekday, live, date, ticket, avatars, venue, groupLine, label, covers, conflict, propose};
}

export function isFriendsInboxEmpty(groupCount: number, loaded: boolean, hasMore: boolean | undefined, error: string | null, hasOuting: boolean) {
  return loaded && !hasMore && !error && !hasOuting && groupCount === 0;
}

export function shouldOfferFriendsProposal(groupCount: number, acceptedCount: number, confirmed: boolean, hasOuting: boolean, dismissed: boolean) {
  return confirmed && groupCount >= 1 && groupCount <= 2 && acceptedCount > 0 && !hasOuting && !dismissed;
}
