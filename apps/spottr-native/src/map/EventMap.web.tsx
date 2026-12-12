import React from 'react';
import { VectorEventMap } from './VectorEventMap.web';
import { usePreferences } from '../usePreferences';
import type { EventMapProps } from './types';
export function EventMap(props: EventMapProps) {
  const { copy } = usePreferences();
  return <VectorEventMap {...props} eventLabel={(title,live)=>title+(live?', '+copy('common.liveNow'):'')} clusterLabel={(count,liveCount=0,venue)=>
    copy(liveCount?'eventMap.clusterLive':venue?'eventMap.resultCount':'eventMap.cluster',{count,liveCount})+'. '+
      copy(venue?'eventMap.openVenue':'eventMap.exploreGroup')} label={copy('eventMap.map')} errorLabel={copy('eventMap.loadFailed')} retryLabel={copy('common.retry')} />;
}
