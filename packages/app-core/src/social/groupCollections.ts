import {exactDestination,isPast} from '../outings/timeline';
import type { Copy } from '../i18n/translate';
import type { OutingPlan } from '../outings/model';
import type { FriendGroup } from './groups';
import {
  currentProposal, decisionState, groupCalendar, groupEventDate, groupNightDate, outingTitle,
  type SharedEventEntry,
} from './groupPresentation';

export type CollectionPeriod = 'upcoming' | 'past';

export function collectionPeriods(copy: Copy) {
  return [
    {value: 'upcoming', label: copy('groups.upcoming'), testId: 'group-outings-upcoming'},
    {value: 'past', label: copy('groups.infoPast'), testId: 'group-outings-past'},
  ] as const;
}

function calendarMonth(day: string | undefined, language: string) {
  if (!day) return;
  const date = new Date(day + 'T12:00Z');
  if (!Number.isFinite(date.getTime())) return;
  const month = new Intl.DateTimeFormat(language.startsWith('ro') ? 'ro-RO' : 'en-GB',
    {month: 'long', timeZone: 'Europe/Bucharest'}).format(date);
  return {key: day.slice(0, 7), month: month.charAt(0).toUpperCase()+month.slice(1), year: day.slice(0,4)};
}

const localDay = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function sharedCover(entry: SharedEventEntry, language: string, copy: Copy, more: boolean) {
  const { event, outingContext: context } = entry;
  const session = event?.program?.sessions.find(s => s.id === context?.sessionId);
  const start = session?.startTime ?? context?.startTime ?? event?.startTime;
  const day = context?.outingDate ?? session?.date ??
    (start && Number.isFinite(Date.parse(start)) ? localDay.format(new Date(start)) : undefined);
  const sources = entry.sources ?? [entry];
  const authors = [...new Map(sources.filter(m => m.username).map(m => [m.senderId, m])).values()];
  return {
    month: calendarMonth(day, language),
    date: groupEventDate(start, language),
    place: [context?.location ?? event?.location, event?.city].filter(Boolean).join(' · '),
    authors: authors.slice(0, 2),
    sources,
    by: sources.length > 1 ? copy('groups.infoShares', {times: String(sources.length) + (more ? '+' : '')})
      : entry.username || copy('groups.infoUnknownSource'),
  };
}

export function historySummary(plan:OutingPlan,copy:Copy){
  const archive=plan.history,reason=archive?.reason??plan.outcome;
  const count=archive?.proposalCount??plan.historicalProposalCount;
  const confirmed=archive?.confirmedCount;
  if(plan.successorId||reason==='replaced')return copy('groups.planReplaced');
  if(plan.lifecycle==='cancelled'||plan.destinationStatus==='cancelled')return copy('groups.cancelled');
  if(plan.destinationInvalid||reason==='changed')return copy('groups.pinChanged');
  if(reason==='unknown')return copy('groups.oldUnknown');
  if(!plan.outingDate||reason==='no_date')return copy('groups.oldNoDate');
  if(reason==='reopened')return copy('groups.oldReopen');
  if(reason==='withdrawn')return copy('groups.oldWithdrawn');
  if(reason==='voting_closed')return copy('groups.oldNoVote');
  if(plan.chosenEventId)return confirmed==null?copy('groups.completed'):copy(confirmed?'groups.oldConfirmed':'groups.oldNobody',{count:confirmed});
  if(count===0||reason==='no_proposals')return copy('groups.oldNoIdeas');
  if(count)return copy('groups.oldNoChoice',{count});
  return copy('groups.oldUnknown');
}

function preview(plan: OutingPlan, group: FriendGroup, language: string, copy: Copy, now: number) {
  const chosen = exactDestination(plan);
  const day = plan.outingDate;
  const past = isPast(plan,now);
  const live = !past && !plan.destinationInvalid && !!chosen && chosen.eventStatus !== 'cancelled'
    && chosen.eventStatus !== 'postponed' && Date.parse(chosen.startTime) <= now
    && (!chosen.endTime || Date.parse(chosen.endTime) > now);
  const proposals = past&&!plan.chosenEventId ? plan.options.filter(o=>!!o.title.trim()&&(!o.eventStatus||o.eventStatus==='published'||o.eventStatus==='cancelled')) : plan.options.filter(option=>currentProposal(plan,option,now));
  const compare = proposals.length > 0;
  const suggest = !past && !!day && !plan.chosenEventId && !compare
    && (!plan.decisionAt || Date.parse(plan.decisionAt) > now);
  const votes = (option: OutingPlan['options'][number]) => {
    const poll = decisionState(plan, undefined, { group, now, eventId: option.eventId });
    const count=past?plan.history?.options?.find(o=>o.eventId===option.eventId&&o.sessionId===option.sessionId)?.votes:poll.choices[0]?.count;
    return {option,votes:count===undefined?'':copy('groups.infoVotes',{count})};
  };
  const photos = proposals.slice(0,2).map(votes);
  const summary = decisionState(plan, undefined, {group, now});
  const coming = summary.kind === 'attendance' ? summary.choices.find(c => c.value === 'yes')?.count ?? 0 : 0;
  const members = plan.members.filter(m => m.status === 'accepted' && group.members.some(g => g.userId === m.userId && g.status === 'accepted'));
  const places = chosen ? chosen.location : plan.city;
  const status = past ? historySummary(plan,copy) : plan.lifecycle === 'cancelled' ? copy('groups.cancelled')
    : plan.chosenEventId ? plan.destinationInvalid || !chosen ? copy('groups.eventUnavailable') : copy('groups.comingCount',{count:coming})
    : compare ? copy('groups.suggestionsCount',{count:proposals.length}) : day ? copy('groups.noSuggestionsYet') : copy('groups.poll');
  const label = chosen ? chosen.title.trim()||copy('groups.eventUnavailable') : compare ? copy('groups.infoWhere') :
    outingTitle(plan,language) || groupNightDate(day,language) || copy('groups.infoPickDay');
  const caption = [places, status].filter(Boolean).join(' · ');
  return {
    plan, primary:!past&&group.primaryOuting?.id===plan.id, live, past, day, compare, suggest, photos, chosen, label, caption, members:members.slice(0,3),
    month: calendarMonth(day, language), calendar: groupCalendar(day, language),
    date: groupNightDate(day,language,now),
  };
}

export function groupOutingRows(group: FriendGroup | undefined, language: string, copy: Copy, now = Date.now()) {
  if (group?.status !== 'accepted') return [];
  return group.outings
    .filter(p => p.status === 'accepted' && (!p.groupId || p.groupId === group.id)
      && (!p.membershipId || group.membershipId === p.membershipId))
    .map(p => preview(p,group,language,copy,now))
    .sort((a,b) => Number(a.past)-Number(b.past) || Number(b.primary)-Number(a.primary) || Number(b.live)-Number(a.live)
      || (a.past ? (b.day ?? '').localeCompare(a.day ?? '') : (a.day ?? '9999').localeCompare(b.day ?? '9999'))
      || a.plan.id.localeCompare(b.plan.id));
}

export type OutingCollectionRow = ReturnType<typeof groupOutingRows>[number];
export type CollectionMonth = ReturnType<typeof calendarMonth>;

export function groupNameInput(value: string) {
  // The API limits Unicode code points. A native maxLength counts UTF-16 units.
  return Array.from(value).slice(0,80).join('');
}
