import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Linking, StyleSheet } from 'react-native';
import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';
import { WebView } from 'react-native-webview';
import type { EditorMapProps } from '@packages/app-core/venues/editorMap';
import { isMapCredit, isMapDocument } from '../map/webview/bridge';
import { readVenueMessage } from './mapBridge';
import { useVenueLogos } from '../map/useVenueLogos';

let documentPromise: Promise<string> | undefined;
function loadDocument() {
  return documentPromise ??= (async () => {
    const asset = Asset.fromModule(require('../map/webview/venue-map.html'));
    await asset.downloadAsync();
    if (!asset.localUri) throw Error('Map document unavailable');
    return new File(asset.localUri).text();
  })().catch(error => { documentPromise = undefined; throw error; });
}

export function VenueMap(props: EditorMapProps) {
  const images = useVenueLogos([props.spec.logo]);
  const [html, setHtml] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const latest = useRef(props);
  latest.current = props;
  const web = useRef<WebView<{}>>(null);
  const ready = useRef(false);
  const revision = useRef(0);
  const sent = useRef('');
  const context = useRef('');
  const reportFailure = () => latest.current.onAction({ kind: 'status', status: 'error' });
  useEffect(() => {
    let active = true;
    ready.current = false;
    void loadDocument().then(data => { if (active) setHtml(data); })
      .catch(() => { if (active) reportFailure(); });
    return () => { active = false; ready.current = false; };
  }, [attempt]);
  const send = (force = false) => {
    if (!ready.current || !web.current) return;
    const source = latest.current.spec;
    const spec = { ...source, logo: source.logo && images.get(source.logo) };
    const state = JSON.stringify(spec);
    if (!force && sent.current === state) return;
    const next = JSON.stringify([spec.session,spec.anchor, spec.mode, spec.zone, spec.selected,spec.roomId,spec.objectIds,spec.plan]);
    // Camera reports and intermediate drag points should not invalidate the next
    // point of the same gesture or reload the locally bundled MapLibre page.
    if (force || next !== context.current) revision.current++;
    context.current = next;
    sent.current = state;
    web.current.postMessage(JSON.stringify({ revision: revision.current, spec }));
  };
  useEffect(() => { send(); }, [props.spec, images]);
  const source = useMemo(() => html ? { html, baseUrl: 'https://spottr-map.invalid/' } : undefined, [html]);
  const retry = () => { ready.current = false; setAttempt(n => n + 1); };
  if (!source) return null;
  return <WebView<{}> testID="venue-editor-map" ref={web} key={attempt} source={source}
    style={StyleSheet.absoluteFill} originWhitelist={['*']} javaScriptEnabled
    setSupportMultipleWindows={false} scrollEnabled={false} bounces={false}
    onShouldStartLoadWithRequest={request => {
      if (isMapDocument(request.url)) return true;
      if (isMapCredit(request.url)) void Linking.openURL(request.url).catch(() => {});
      return false;
    }}
    onMessage={({ nativeEvent }) => {
      const message = readVenueMessage(nativeEvent.data, revision.current);
      if (message === 'ready') { ready.current = true; send(true); }
      else if (ready.current && message) latest.current.onAction(message);
    }}
    onError={reportFailure} onContentProcessDidTerminate={retry} onRenderProcessGone={retry} />;
}
