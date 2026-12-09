"use client";
import { useMemo } from 'react';
import { isEventLive, type TimedEvent } from '@packages/app-core/events/live';
import { useDashboardClock } from './useDashboardClock';

export function useLiveEvent(event: TimedEvent) {
  const rows=useMemo(()=>[{startTime:event.startTime??'',endTime:event.endTime??''}],[event.startTime,event.endTime]);
  return isEventLive(event,useDashboardClock(rows));
}
