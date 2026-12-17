import { eventCategories } from './categories';
import { defaultEventFilters } from './constants';
import type { EventFilters } from './types';

export const DISCOVERY_TIME_ZONE = 'Europe/Bucharest';
export const primaryMusic = ['TECHNO', 'HOUSE', 'HIP-HOP', 'DRUM & BASS', 'POP'];
export const eventTypes = ['PARTY', 'FESTIVAL', 'CONCERT', 'EXPO', 'OTHER'];
export const otherMusic = eventCategories.filter(value => !primaryMusic.includes(value) && !eventTypes.includes(value));
export const atmospheres = ['Chill', 'Energetic', 'Underground', 'Mainstream'];
export const settings = ['Indoor', 'Outdoor'];
export const maximumDistance = 50;

export const dateFilterLabels = {
  'See all': 'filters.anyDate',
  Tonight: 'filters.tonight',
  Tomorrow: 'filters.tomorrow',
  'This weekend': 'filters.weekend',
  'Next week': 'filters.nextWeek',
} as const;

export function filterOptionLabel(value: string) {
  const keys: Record<string, string> = {
    'HIP-HOP': 'hipHop', 'DRUM & BASS': 'drumAndBass',
  };
  return `filters.options.${keys[value] ?? value.toLowerCase()}`;
}

export function mapFilterKey(filters: EventFilters, search: string, shortcut?: {
  city: string; kind: string; genre?: string | null; coords?: readonly [number, number] | null;
} | null) {
  return JSON.stringify([filters.city, filters.distance, filters.date, filters.dateFrom || '', filters.dateTo || '',
    [...filters.categories].sort(), [...filters.vibes].sort(), search,
    shortcut && [shortcut.city, shortcut.kind, shortcut.genre, shortcut.coords]]);
}

export function resetDiscoveryFilters(filters: EventFilters): EventFilters {
  return { ...defaultEventFilters, q: filters.q };
}

export function toggleDiscoveryOption(values: string[], value: string) {
  return values.includes(value) ? values.filter(item => item !== value) : [...values, value];
}

export function setDiscoverySetting(filters: EventFilters, value: string): EventFilters {
  return { ...filters, vibes: [...filters.vibes.filter(vibe => !settings.includes(vibe)), ...(value ? [value] : [])] };
}

export function validDiscoveryDate(filters: EventFilters) {
  return filters.date !== 'Custom' || (validCalendarDay(filters.dateFrom) && validCalendarDay(filters.dateTo) && filters.dateFrom <= filters.dateTo);
}

export function commitDiscoveryFilters(draft: EventFilters, current: EventFilters): EventFilters {
  const same = (left: string[], right: string[]) => left.length === right.length && left.every(value => right.includes(value));
  const dateFrom = draft.date === 'Custom' ? draft.dateFrom : undefined;
  const dateTo = draft.date === 'Custom' ? draft.dateTo : undefined;
  if (draft.date === current.date && dateFrom === (current.dateFrom || undefined) && dateTo === (current.dateTo || undefined)
    && draft.city === current.city && draft.distance === current.distance
    && same(draft.categories, current.categories) && same(draft.vibes, current.vibes)) return current;
  return { ...draft, dateFrom, dateTo, q: current.q };
}

export function discoveryFilterCount(filters: EventFilters, hasRadius: boolean) {
  return Number(filters.date !== 'See all') + Number(Boolean(filters.city) || hasRadius)
    + Number(filters.categories.some(value => !eventTypes.includes(value)))
    + Number(filters.categories.some(value => eventTypes.includes(value)))
    + Number(filters.vibes.some(value => !settings.includes(value)))
    + Number(filters.vibes.some(value => settings.includes(value)));
}

/** The events API accepts a rectangle. Both clients then check the exact circle. */
export function discoveryLocationQuery(city: string, center: readonly [number, number] | null, distance: number) {
  if (!center || distance <= 0) return { city: city || undefined };
  const [latitude, longitude] = center;
  const angle = distance / 6371;
  const latDelta = angle * 180 / Math.PI;
  const lonDelta = Math.asin(Math.min(1, Math.sin(angle) / Math.cos(latitude * Math.PI / 180))) * 180 / Math.PI;
  const allLongitudes = Math.abs(latitude) + latDelta >= 90 || longitude - lonDelta < -180 || longitude + lonDelta > 180;
  return {
    latMin: Math.max(-90, latitude - latDelta),
    latMax: Math.min(90, latitude + latDelta),
    lonMin: allLongitudes ? -180 : longitude - lonDelta,
    lonMax: allLongitudes ? 180 : longitude + lonDelta,
  };
}
export function activeDiscoveryStart(start:string|undefined,now=new Date().toISOString()) {return start&&start>now?start:now;}
export function normalizeDiscoverySearch(value: string) { return Array.from(value.replace(/\s+/g,' ').trim()).slice(0,120).join(''); }
export function validCalendarDay(value: unknown): value is string {
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const date=new Date(value+'T12:00:00Z');
  return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value&&value>='1970-01-01'&&value<='2100-12-31';
}
export function shiftCalendarDay(value: string, days: number) {
  const date=new Date(value+'T12:00:00Z');date.setUTCDate(date.getUTCDate()+days);return date.toISOString().slice(0,10);
}
const localDateFormat=new Intl.DateTimeFormat('en-CA',{timeZone:DISCOVERY_TIME_ZONE,year:'numeric',month:'2-digit',day:'2-digit'});
export function productToday(now=new Date()) {
  const parts=localDateFormat.formatToParts(now);
  const get=(key:string)=>parts.find(part=>part.type===key)!.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}
export function productMidnight(day:string) {
  const [year,month,date]=day.split('-').map(Number) as [number,number,number];
  const utc=Date.UTC(year,month-1,date);
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:DISCOVERY_TIME_ZONE,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(new Date(utc));
  const get=(key:string)=>Number(parts.find(part=>part.type===key)!.value);
  const wall=Date.UTC(get('year'),get('month')-1,get('day'),get('hour'),get('minute'),get('second'));
  return new Date(utc-(wall-utc)).toISOString();
}
export function calendarCells(month:string) {
  const first=month.slice(0,7)+'-01',weekday=new Date(first+'T12:00:00Z').getUTCDay();
  return Array.from({length:42},(_,index)=>shiftCalendarDay(first,index-(weekday+6)%7));
}
export function selectCalendarDay(from:string,to:string,day:string,range:boolean) {
  if(!range)return {dateFrom:day,dateTo:day};
  if(!from||to)return {dateFrom:day,dateTo:''};
  return {dateFrom:day<from?day:from,dateTo:day<from?from:day};
}
export function eventMatchesSearch(event:{id:string;title:string;locationName?:string;city?:string;category?:string},query:string) {
  return !query||[event.title,event.locationName,event.city,event.category,event.id].join(' ').toLowerCase().includes(query.toLowerCase());
}
export function eventWithinDistance(event:{latitude?:number|null;longitude?:number|null},center:readonly[number,number]|null,km:number) {
  if(!center || km<=0)return true;
  return eventDistanceKm(event, center) <= km;
}
export function eventDistanceKm(event:{latitude?:number|null;longitude?:number|null},center:readonly[number,number]) {
  const lat=event.latitude,lon=event.longitude;
  if(typeof lat!=='number'||typeof lon!=='number'||!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)return Infinity;
  const rad=(value:number)=>value*Math.PI/180;
  const a=Math.sin(rad(lat-center[0])/2)**2+Math.cos(rad(center[0]))*Math.cos(rad(lat))*Math.sin(rad(lon-center[1])/2)**2;
  return 6371*2*Math.atan2(Math.sqrt(Math.min(1,a)),Math.sqrt(Math.max(0,1-a)));
}
