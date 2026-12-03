import type { ViewInstance } from 'react-native';
import React, { useEffect, useRef } from 'react';
import { AppState, Platform, View, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { randomUUID } from 'expo-crypto';
import { accountApi } from '../auth/AuthProvider';
let viewer: string | undefined;
const impressions = new Set<string>();
export function trackPromotion(campaignId: string | undefined, metric: 'impression' | 'click', until?: number) {
  if (!campaignId || (until !== undefined && !(Date.now() < until)) || (metric === 'impression' && impressions.has(campaignId))) return;
  if (metric === 'impression') impressions.add(campaignId);
  viewer ??= randomUUID();
  void accountApi('/promotions/' + encodeURIComponent(campaignId) + '/track', { method: 'POST', token: null, body: { metric, viewerKey: viewer } }).catch(() => { if (metric === 'impression') impressions.delete(campaignId); });
}
export function VisiblePromotion({ campaignId, children, style, onVisibilityChange, enabled = true, until }: React.PropsWithChildren<{
  campaignId?: string; style?: StyleProp<ViewStyle>; onVisibilityChange?: (visible: boolean) => void; enabled?: boolean; until?: number;
}>) {
  const ref = useRef<ViewInstance>(null), focused = useIsFocused(), viewport = useWindowDimensions();
  useEffect(() => {
    if (!focused || !enabled || (!onVisibilityChange && (!campaignId || impressions.has(campaignId)))) return;
    let active = true;
    const report = (visible: boolean) => {
      if (!active) return;
      onVisibilityChange?.(visible);
      if (visible && campaignId) trackPromotion(campaignId, 'impression', until);
    };
    if (Platform.OS === 'web') {
      const element = ref.current as unknown as Element;
      if (!element) return;
      let intersecting = false;
      const update = () => report(intersecting && document.visibilityState === 'visible');
      const observer = new IntersectionObserver(entries => { intersecting = entries.some(e => e.isIntersecting && e.intersectionRatio >= .5); update(); }, { threshold: .5 });
      observer.observe(element);
      document.addEventListener('visibilitychange', update);
      return () => { active = false; observer.disconnect(); document.removeEventListener('visibilitychange', update); };
    }
    const timer = setInterval(() => {
      if (AppState.currentState !== 'active') return;
      ref.current?.measureInWindow((x, y, width, height) => report(width > 0 && height > 0 && x + width / 2 >= 0 && x + width / 2 <= viewport.width && y + height / 2 >= 0 && y + height / 2 <= viewport.height));
    }, 600);
    return () => { active = false; clearInterval(timer); };
  }, [campaignId, focused, enabled, onVisibilityChange, until, viewport.height, viewport.width]);
  return <View ref={ref} collapsable={false} style={style}>{children}</View>;
}
