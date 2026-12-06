import type {components} from '@packages/api-client/schema';
import {validCalendarDay} from '../events/discoveryFilters';
import {isOutingId} from '../outings/model';

export type FriendsOuting = components['schemas']['FriendsOutingSummary'];
type FriendsOutingPage = components['schemas']['FriendsOutingPage'];
const stages = ['ongoing', 'upcoming', 'choosing', 'replace_destination'];
const time = (value: unknown) => typeof value === 'string' && Number.isFinite(Date.parse(value));

export function parseFriendsOutingPage(value: unknown): FriendsOutingPage {
  const page = value as Partial<FriendsOutingPage> | null;
  if (!page || typeof page.hasMore !== 'boolean' || !Array.isArray(page.items) || (page.hasMore && !page.items.length)
    || !page.items.every(item => {
      if (!item || !isOutingId(item.groupId) || !isOutingId(item.outingId) || typeof item.groupName !== 'string'
        || !validCalendarDay(item.outingDate) || !time(item.endsAt) || !stages.includes(item.stage)
        || !Array.isArray(item.members) || !item.members.every(member => member?.status === 'accepted' && isOutingId(member.userId)
          && typeof member.username === 'string' && (member.avatarUrl === undefined || typeof member.avatarUrl === 'string'))) return false;
      const event = item.destination;
      return item.stage === 'ongoing' || item.stage === 'upcoming'
        ? !!event && typeof event.title === 'string' && time(event.startTime) && Date.parse(event.startTime)<Date.parse(item.endsAt)
          && (event.imageUrl === undefined || typeof event.imageUrl === 'string')
        : event === undefined;
    })) throw new Error('Invalid friends outing summary');
  return page as FriendsOutingPage;
}

export const friendsPromptKey = (userId: string) => 'spottr.friends.propose.v1.' + userId;

export function isFriendsInboxEmpty(groupCount: number, loaded: boolean, hasMore: boolean | undefined, error: string | null, hasOuting: boolean) {
  return loaded && !hasMore && !error && !hasOuting && groupCount === 0;
}

export function shouldOfferFriendsProposal(groupCount: number, acceptedCount: number, confirmed: boolean, hasOuting: boolean, dismissed: boolean) {
  return confirmed && groupCount >= 1 && groupCount <= 2 && acceptedCount > 0 && !hasOuting && !dismissed;
}
