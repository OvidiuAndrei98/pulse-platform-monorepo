import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Linking, Platform, StyleSheet, View } from 'react-native';
import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';
import { WebView } from 'react-native-webview';
import { usePreferences } from '../usePreferences';
import { Feedback } from '../ui/common';
import { isLive } from '../data/events';
import { validCoordinate, type Coordinate } from '@packages/app-core/maps/geometry';
import { isMapCredit, isMapDocument, parseMapMessage, type WebMapState } from './webview/bridge';
import type { EventMapProps } from './types';
import { writeMapTrace } from './mapTransitionTrace';
import { useIosMapPinVisibility } from './useIosMapPinVisibility';
import { mapVenueLogos } from './venueLogo';
import { useVenueLogos } from './useVenueLogos';

let documentPromise: Promise<string> | undefined;
function loadDocument() {
  // Bundle the renderer and worker locally so this works through a Metro tunnel.
  return documentPromise ??= (async () => {
    const asset = Asset.fromModule(require('./webview/event-map.html'));
    await asset.downloadAsync();
    if (!asset.localUri) throw new Error('Map document unavailable');
    return new File(asset.localUri).text();
  })().catch(error => { documentPromise = undefined; throw error; });
}

export function EventMapExpoGo(props: EventMapProps) {
  const { copy } = usePreferences();
  // WebView's default generic is undefined, which collapses its props to never.
  const web = useRef<WebView<{}>>(null), latest = useRef(props), ready = useRef(false);
  latest.current = props;
  const [html, setHtml] = useState<string>(), [failed, setFailed] = useState(false), [attempt, setAttempt] = useState(0);
  useEffect(() => { props.onErrorChange?.(failed); }, [failed, props.onErrorChange]);
  const [reducedMotion, setReducedMotion] = useState(false);
  const pinMotionActive = useIosMapPinVisibility();
  useEffect(() => {
    let disposed = false;
    ready.current = false;
    void loadDocument().then(value => { if (!disposed) setHtml(value); }).catch(() => { if (!disposed) setFailed(true); });
    return () => { disposed = true; ready.current = false; };
  }, [attempt]);
  useEffect(() => {
    let disposed = false;
    void AccessibilityInfo.isReduceMotionEnabled().then(value => { if (!disposed) setReducedMotion(value); }).catch(() => {});
    const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', setReducedMotion);
    return () => { disposed = true; listener.remove(); };
  }, []);
  const catalogue = useMemo(() => props.events.filter(event => !event.locationDisputed && validCoordinate(event as Coordinate)).map(event => ({
    id: event.id, title: event.title, program:event.program, venueId:event.venueId, venueDesign:event.venueDesign, googlePlaceId:event.googlePlaceId, locationName:event.locationName, latitude: event.latitude!, longitude: event.longitude!, live: isLive(event), startTime:event.startTime,endTime:event.endTime,status:event.status,
  })), [props.events]);
  const sources = useMemo(() => JSON.stringify([...mapVenueLogos(
    props.events,props.center,props.zoom,props.now??Date.now(),props.selected
  )].sort()), [props.events,props.center.latitude,props.center.longitude,props.zoom,props.now,props.selected]);
  const links = useMemo(() => new Map<string,string>(JSON.parse(sources)),[sources]);
  const images = useVenueLogos([...links.values()]);
  const events = useMemo(() => {
    if(!links.size||!images.size)return catalogue;
    return catalogue.map(row => {
      const source=links.get(row.id),bannerUrl=source&&images.get(source);
      return bannerUrl?{...row,bannerUrl}:row;
    });
  },[catalogue,links,images]);
  const view = useMemo<Omit<WebMapState, 'events' | 'dataRevision'>>(() => ({
    center: props.center, zoom: props.zoom, scope: props.scope, slotContext:props.slotContext, selected: props.selected, location: props.location,
    attributionBottom: props.attributionBottom ?? 112, layoutBottom: props.layoutBottom, obstacles:props.obstacles, focus: props.focus ?? null, reducedMotion,
    iosEventPins: true as const, pinMotionActive,
    liveLabel:copy('common.liveNow'),clusterLiveLabel:copy('eventMap.clusterLive',{count:'{count}',liveCount:'{liveCount}'}),
    label: copy('eventMap.map'), clusterLabel: copy('eventMap.cluster_other', { count: '{count}' }),
    venueCountLabel:copy('eventMap.resultCount_other',{count:'{count}'}),
    openVenueLabel:copy('eventMap.openVenue'), exploreGroupLabel:copy('eventMap.exploreGroup'),
  }), [props.scope, props.slotContext, props.center.latitude, props.center.longitude, props.zoom, props.selected, props.location,
    props.attributionBottom, props.layoutBottom, props.obstacles, props.focus?.id, props.focus?.revision, props.focus?.visibleOnly, reducedMotion, pinMotionActive, copy]);
  const sent = useRef<{ events: typeof events; view: typeof view; revision: number } | null>(null);
  const sendView = (force = false) => {
    if (!ready.current || !web.current) return;
    const previous = sent.current;
    if (!force && previous?.view === view && previous.events === events) return;
    const replaced = !previous || previous.events !== events || previous.view.scope !== view.scope ||
      previous.view.slotContext !== view.slotContext;
    const revision = (previous?.revision ?? 0) + Number(replaced);
    web.current.postMessage(JSON.stringify({ ...view, dataRevision: revision, ...(force || replaced ? { events } : {}) }));
    sent.current = { events, view, revision };
  };
  useEffect(() => { sendView(); }, [events, view]);
  // A viewport update must not replace the source and reload the document.
  const source = useMemo(() => html ? { html, baseUrl: 'https://spottr-map.invalid/' } : undefined, [html]);
  const retry = () => { ready.current = false; setFailed(false); setAttempt(value => value + 1); };
  return <>
    {source && <WebView<{}> key={attempt} ref={web} testID="event-map" source={source} style={s.map}
      originWhitelist={['*']} javaScriptEnabled scrollEnabled={false} bounces={false}
      setSupportMultipleWindows={false} allowsInlineMediaPlayback={false}
      onShouldStartLoadWithRequest={request => {
        if (isMapDocument(request.url)) return true;
        if (isMapCredit(request.url)) void Linking.openURL(request.url).catch(() => {});
        return false;
      }}
      onMessage={event => {
        const incoming = parseMapMessage(event.nativeEvent.data);
        if (!incoming) return;
        const current = latest.current;
        if (incoming.type === 'select' || incoming.type === 'group') {
          const last = sent.current;
          if (!last || !ready.current || last.events !== events || incoming.dataRevision !== last.revision || incoming.scope !== current.scope) return;
        }
        switch (incoming.type) {
          case 'ready': ready.current = true; sendView(true); break;
          case 'error': setFailed(incoming.failed); break;
          case 'group': {
            const ids=new Set(current.events.map(item=>item.id));
            if(incoming.ids.every(id=>ids.has(id)))current.onGroup(incoming.ids, incoming.frontId);
            break;
          }
          case 'select':
            if (incoming.id === null || current.events.some(item => item.id === incoming.id)) current.onSelect(incoming.id);
            break;
          case 'viewport': current.onViewport(incoming.center, incoming.zoom); break;
          case 'point': current.onSelectedPoint(incoming.point); break;
        }
      }}
      onError={() => setFailed(true)}
      onContentProcessDidTerminate={() => { writeMapTrace(0, 'webview-content-terminated'); retry(); }}
      onRenderProcessGone={() => { writeMapTrace(0, 'webview-renderer-gone'); retry(); }}/>}
    {failed && !props.onErrorChange && <View style={s.failure}><Feedback compact title={copy('eventMap.loadFailed')} retry={retry}/></View>}
  </>;
}
const s = StyleSheet.create({
  map: { ...StyleSheet.absoluteFill, backgroundColor: '#101012' },
  failure: { position: 'absolute', top: 90, left: 16, right: 76, maxWidth: 420 },
});
