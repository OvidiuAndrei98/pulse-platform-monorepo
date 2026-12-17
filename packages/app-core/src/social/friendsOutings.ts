import type {components} from '@packages/api-client/schema';
import {validCalendarDay} from '../events/discoveryFilters';
import {isOutingId} from '../outings/model';
import type {Copy} from '../i18n/translate';
import {friendsOutingPresentation, groupEventStamp} from './groupPresentation';

export type FriendsOuting = components['schemas']['FriendsOutingSummary'];
type FriendsOutingPage = components['schemas']['FriendsOutingPage'];
const stages = ['ongoing', 'upcoming', 'choosing', 'replace_destination'];
const ticketStates = ['unknown','none','processing','offered','valid','used','expired'];
const time = (value: unknown) => typeof value === 'string' && Number.isFinite(Date.parse(value));
function validPreview(event: NonNullable<FriendsOuting['destination']> | undefined) {
  return !!event && typeof event.title === 'string' && time(event.startTime)
    && (event.imageUrl === undefined || typeof event.imageUrl === 'string');
}

export function parseFriendsOutingPage(value: unknown): FriendsOutingPage {
  const page = value as Partial<FriendsOutingPage> | null;
  if (!page || typeof page.hasMore !== 'boolean' || !Array.isArray(page.items) || (page.hasMore && !page.items.length)
    || !page.items.every(item => {
      if (!item || !isOutingId(item.groupId) || !isOutingId(item.outingId) || typeof item.groupName !== 'string'
        || !validCalendarDay(item.outingDate) || !time(item.endsAt) || !stages.includes(item.stage)
        || !Array.isArray(item.members) || !item.members.every(member => member?.status === 'accepted' && isOutingId(member.userId)
          && typeof member.username === 'string' && (member.avatarUrl === undefined || typeof member.avatarUrl === 'string'))) return false;
      if (item.city !== undefined && typeof item.city !== 'string'
        || item.location !== undefined && typeof item.location !== 'string'
        || item.myTicketState !== undefined && !ticketStates.includes(item.myTicketState)
        || item.confirmedCount !== undefined && (!Number.isInteger(item.confirmedCount) || item.confirmedCount < 0 || item.confirmedCount > item.members.length)
        || item.proposalCount !== undefined && (!Number.isInteger(item.proposalCount) || item.proposalCount < 0)) return false;
      if (item.proposals !== undefined && (!Array.isArray(item.proposals)
        || item.proposals.length > Math.min(2, item.proposalCount ?? 0)
        || item.stage !== 'choosing' && item.proposals.length > 0
        || !item.proposals.every(validPreview))) return false;
      const event = item.destination;
      return item.stage === 'ongoing' || item.stage === 'upcoming'
        ? !!event && validPreview(event) && Date.parse(event.startTime)<Date.parse(item.endsAt)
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

export function friendsHighlight(item: FriendsOuting, actor: string, language: string, copy: Copy) {
  const content = friendsOutingPresentation(item, actor, language, copy);
  const live = item.stage === 'ongoing';
  const locale = language.startsWith('ro') ? 'ro-RO' : 'en-GB';
  const weekday = new Intl.DateTimeFormat(locale, {weekday:'short', timeZone:'Europe/Bucharest'})
    .format(new Date(item.outingDate + 'T12:00:00Z')).replace(/\.$/u,'').toLocaleUpperCase(locale);
  const day = String(Number(item.outingDate.slice(-2)));
  const venue = [item.location, item.city].filter(Boolean).join(' · ');
  const count = item.stage === 'choosing' ? item.proposalCount ?? 0 : 0;
  const stamp = count ? groupEventStamp(item.outingDate + 'T12:00Z', language) : undefined;
  const date = stamp ? [stamp.day,stamp.month,stamp.year].filter(Boolean).join('\u00a0')
    : [live ? copy('friendsHub.happening') : '', content.date].filter(Boolean).join(' · ');
  const ticket = item.destination && item.myTicketState === 'valid' ? copy('friendsHub.haveTicket') : '';
  const participants = item.confirmedCount ? copy(item.confirmedCount === 1 ? 'friendsHub.oneComing' : 'groups.comingCount', {count:item.confirmedCount}) : '';
  // The count is authoritative, even with missing posters or a pre-preview server.
  const covers = item.destination ? [item.destination.imageUrl]
    : Array.from({length:Math.min(count, 2)}, (_, i) => item.proposals?.[i]?.imageUrl);
  const groupLine = item.destination ? [participants,content.group].filter(Boolean).join(' · ')
    : [content.group,date,!count && item.city].filter(Boolean).join(' · ');
  const singleTitle = count === 1 ? item.proposals?.[0]?.title : undefined;
  const title = item.stage !== 'choosing' ? content.title : singleTitle || copy(count ? 'groups.ballotTitle' : 'groups.whereNext');
  const action = item.destination ? copy('groups.detailsLink') : item.stage === 'replace_destination' ? copy('groups.otherEvent')
    : count === 1 ? copy('groups.ballotOne') : count ? copy('groups.suggestionsCount', {count}) : copy('groups.proposeEvent');
  const members = item.members.filter(person => person.userId !== actor);
  const avatars = (members.length ? members : item.members).slice(0,3);
  const label = [title,item.destination && date,item.destination && venue,groupLine,ticket,
    count > 1 ? copy('friendsHub.compareIdeas',{count}) : action].filter(Boolean).join(', ');
  return {...content, title, action, day, weekday, live, date, ticket, avatars, venue, groupLine, label, covers};
}

export function isFriendsInboxEmpty(groupCount: number, loaded: boolean, hasMore: boolean | undefined, error: string | null, hasOuting: boolean) {
  return loaded && !hasMore && !error && !hasOuting && groupCount === 0;
}

export function shouldOfferFriendsProposal(groupCount: number, acceptedCount: number, confirmed: boolean, hasOuting: boolean, dismissed: boolean) {
  return confirmed && groupCount >= 1 && groupCount <= 2 && acceptedCount > 0 && !hasOuting && !dismissed;
}
