import React, { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { AudioLines, Check, Disc3, Drum, Guitar, Headphones, Mic2, Music2, Piano, Radio, Waves, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { filterOptionLabel } from '@packages/app-core/events/discoveryFilters';
import { homeGenres, validHomeGenres } from '@packages/app-core/events/localHome';
import { drawerDesign } from '@packages/app-core/presentation/drawerDesign';
import { ActionButton } from '../ui/ActionButton';
import { AppSheet } from '../ui/AppSheet';
import { AppSheetScrollView } from '../ui/AppSheetScrollView';
import { Text } from '../ui/Text';
import { colors } from '../ui/theme';
import { usePreferences } from '../usePreferences';
import { CityChoices } from './DiscoveryFiltersSheet';

const artwork: Record<string, [typeof Music2, string, string]> = {
  TECHNO: [AudioLines, '#242234', '#a299d2'], HOUSE: [Disc3, '#202d2c', '#9dc3bc'],
  'HIP-HOP': [Mic2, '#302321', '#c69983'], 'DRUM & BASS': [Drum, '#282437', '#b09fce'],
  TRANCE: [Waves, '#1d293b', '#93acca'], HARDSTYLE: [Radio, '#35232b', '#c38ea7'],
  POP: [Headphones, '#322430', '#d2a3c4'], ROCK: [Guitar, '#332825', '#c2a494'],
  INDIE: [Music2, '#252d25', '#b0bba0'], JAZZ: [Piano, '#332c21', '#cdb791'],
};
const label = (id: string, copy: (key: string) => string) => homeGenres.includes(id) ? copy(filterOptionLabel(id)) : id;

export function HomeMusic({ genres, onEdit, onGenre, canExplore }: {
  genres: readonly string[]; onEdit: () => void; onGenre: (id: string) => void; canExplore: boolean;
}) {
  const { copy } = usePreferences('copy'), { fontScale } = useWindowDimensions();
  return <View style={s.section} testID="home-music">
    <View style={s.headingRow}><Text accessibilityRole="header" style={s.header}>{copy('localHome.music')}</Text>
      <Pressable testID="home-genres-edit" accessibilityRole="button" onPress={onEdit} style={s.link}>
        <Text style={{ color: colors.accent }}>{copy('localHome.edit')}</Text>
      </Pressable>
    </View>
    {genres.some(id => !homeGenres.includes(id)) && <Text style={s.hint}>{copy('localHome.invalidGenres')}</Text>}
    <View style={s.grid}>{genres.map(id => {
      const [Icon, tint, ink] = artwork[id] ?? [Music2, '#27272a', '#b8b8bd'];
      return <Pressable key={id} accessibilityRole="button" accessibilityLabel={label(id, copy)}
        disabled={!canExplore || !homeGenres.includes(id)} onPress={() => onGenre(id)} testID={'home-genre-' + id}
        style={[s.tile, { flexBasis: fontScale > 1.4 ? '100%' : '46%', backgroundColor: tint }]}>
        <View pointerEvents="none" style={s.art}><Icon size={64} strokeWidth={1.3} color={ink} /></View>
        <Text style={s.genreName}>{label(id, copy)}</Text>
      </Pressable>;
    })}</View>
  </View>;
}

function useWebEscape(close: () => void) {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); latest.current(); } };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, []);
}

export function HomeGenreEditor({ genres, save, onClose }: {
  genres: readonly string[]; save: (genres: string[]) => Promise<void>; onClose: () => void;
}) {
  const { copy } = usePreferences('copy'), safe = useSafeAreaInsets();
  const viewport = useWindowDimensions();
  const [headerHeight, setHeaderHeight] = useState(44);
  const [contentHeight, setContentHeight] = useState(240);
  const [footerHeight, setFooterHeight] = useState(56 + Math.max(safe.bottom, 14));
  const height = Math.min(.88, (drawerDesign.handleAreaHeight + headerHeight + contentHeight + footerHeight + 4) / viewport.height);
  const total = Math.min(4, homeGenres.length);
  const [slots, setSlots] = useState<(string | null)[]>(() => Array.from({ length: total }, (_, i) => genres[i] ?? null));
  const [closing, setClosing] = useState(false), [saving, setSaving] = useState(false), [error, setError] = useState(false);
  const inFlight = useRef(false);
  const close = () => { if (!inFlight.current) setClosing(true); };
  useWebEscape(close);
  const draft = slots.filter((id): id is string => id !== null);
  const toggle = (id: string) => {
    if (inFlight.current) return;
    setError(false);
    setSlots(current => {
      const index = current.includes(id) ? current.indexOf(id) : current.indexOf(null);
      return current.map((slot, i) => i === index ? (slot === id ? null : id) : slot);
    });
  };
  const submit = async () => {
    if (inFlight.current || !validHomeGenres(draft)) return;
    inFlight.current = true;
    setSaving(true); setError(false);
    try { await save(draft); setClosing(true); } catch { setError(true); }
    finally { inFlight.current = false; setSaving(false); }
  };
  return <AppSheet open closing={closing} onClose={onClose} onRequestClose={close} contentSized horizontalContent
    maxSurfaceWidth={520} height={height} testID="home-genres-sheet" label={copy('localHome.genresTitle')}
    footer={<View onLayout={e => setFooterHeight(e.nativeEvent.layout.height)} style={[s.footer, { paddingBottom: Math.max(safe.bottom, 14) }]}>
      {error && <Text accessibilityRole="alert" style={s.error}>{copy('localHome.saveError')}</Text>}
      <ActionButton testID="home-genres-save" title={copy('common.save')} busy={saving} disabled={!validHomeGenres(draft)} onPress={submit} />
    </View>}>
    <View style={s.sheetHeading} onLayout={e => setHeaderHeight(e.nativeEvent.layout.height)}><Text accessibilityRole="header" style={s.header}>{copy('localHome.genresTitle')}</Text>
      <Pressable testID="home-genres-close" accessibilityRole="button" accessibilityLabel={copy('common.close')} onPress={close} style={s.close}>
        <X size={20} color={colors.text} />
      </Pressable></View>
    <AppSheetScrollView enableFooterMarginAdjustment={false}>
      <View style={s.sheetContent} onLayout={e => setContentHeight(e.nativeEvent.layout.height)}>
      <Text style={s.hint}>{copy('localHome.selected', { count: draft.length, total })}</Text>
      <View style={s.chips}>{[...new Set([...homeGenres, ...draft])].map(id => {
        const selected = draft.includes(id), disabled = !selected && draft.length >= total;
        return <Pressable key={id} testID={'home-choice-' + id} accessibilityRole="button" accessibilityLabel={label(id, copy)}
          accessibilityState={{ selected, disabled }} disabled={disabled || saving} onPress={() => toggle(id)}
          style={[s.chip, selected && s.selected, disabled && { opacity: .6 }]}>
          {selected && <Check size={16} color={colors.accent} />}<Text style={s.choice}>{label(id, copy)}</Text>
        </Pressable>;
      })}</View></View>
    </AppSheetScrollView>
  </AppSheet>;
}

export function HomeCitySheet({ city, choose, onClose }: { city: string | null; choose: (city: string) => void; onClose: () => void }) {
  const { copy } = usePreferences('copy'), [closing, setClosing] = useState(false);
  const close = () => setClosing(true);
  useWebEscape(close);
  return <AppSheet open closing={closing} onClose={onClose} onRequestClose={close} maxSurfaceWidth={520}
    height={.52} contentSized testID="home-city-sheet" label={copy('localHome.chooseCity')}>
    <View style={s.sheetHeading}><Text accessibilityRole="header" style={s.header}>{copy('localHome.cityTitle')}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={copy('common.close')} onPress={close} style={s.close}><X size={20} color={colors.text} /></Pressable>
    </View>
    <AppSheetScrollView contentContainerStyle={s.sheetContent}><View style={s.chips}><CityChoices city={city}
      onChoose={value => { choose(value); close(); }} /></View></AppSheetScrollView>
  </AppSheet>;
}

const s = StyleSheet.create({
  section: { paddingHorizontal: 20, marginTop: 24, gap: 8 },
  headingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  header: { flex: 1, color: colors.text, fontSize: 18, fontWeight: '700' },
  link: { minHeight: 44, justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  tile: { flexGrow: 1, minHeight: 80, padding: 14, paddingRight: 34, justifyContent: 'flex-end',
    overflow: 'hidden', borderRadius: 18, borderCurve: 'continuous' },
  art: { position: 'absolute', right: -9, top: -4, opacity: .48, transform: [{ rotate: '-16deg' }] },
  genreName: { color: '#fff', fontSize: 17, fontWeight: '700' },
  sheetHeading: { paddingHorizontal: 22, flexDirection: 'row', alignItems: 'center' },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  sheetContent: { padding: 22, gap: 16 },
  hint: { color: colors.muted, fontSize: 14 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 44, borderRadius: 22, borderWidth: 1,
    borderColor: '#ffffff32', backgroundColor: '#ffffff08', paddingHorizontal: 14 },
  selected: { borderColor: colors.accent, backgroundColor: '#ff004415' },
  choice: { color: colors.text, fontSize: 14, fontWeight: '600' },
  footer: { padding: 16, gap: 8 },
  error: { color: colors.danger, fontSize: 14 },
});
