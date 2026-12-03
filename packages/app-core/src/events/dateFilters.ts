import type { EventFilters } from './types';
import { productToday,productMidnight,shiftCalendarDay,validCalendarDay } from './discoveryFilters';
type DateRange={startsAfter?:string;startsBefore?:string};
export function getDiscoveryCalendarRange(today: string, dateFilter?: EventFilters['date'], custom?: Pick<EventFilters,'dateFrom'|'dateTo'>) {
  const range = (first: string, last: string) => ({ first, last });
  if(dateFilter==='Custom'&&validCalendarDay(custom?.dateFrom)&&validCalendarDay(custom?.dateTo)&&custom.dateFrom<=custom.dateTo)
    return range(custom.dateFrom,custom.dateTo);
  switch(dateFilter){
    case 'Tonight':return range(today,today);
    case 'Tomorrow':return range(shiftCalendarDay(today,1),shiftCalendarDay(today,1));
    case 'This weekend':{
      const weekday=new Date(today+'T12:00:00Z').getUTCDay(),start=shiftCalendarDay(today,weekday===0?-1:(6-weekday+7)%7);
      return range(start,shiftCalendarDay(start,1));
    }
    case 'Next week':{
      const weekday=new Date(today+'T12:00:00Z').getUTCDay(),start=shiftCalendarDay(today,((8-weekday)%7)||7);
      return range(start,shiftCalendarDay(start,6));
    }
    default:return null;
  }
}

export function getEventDateRange(dateFilter?:EventFilters['date'],custom?:Pick<EventFilters,'dateFrom'|'dateTo'>):DateRange {
  const now = new Date();
  const range = getDiscoveryCalendarRange(productToday(now), dateFilter, custom);
  if (!range) return {};
  return {
    startsAfter: dateFilter === 'Tonight' ? now.toISOString() : productMidnight(range.first),
    startsBefore: productMidnight(shiftCalendarDay(range.last, 1)),
  };
}
