import React, { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, View, useWindowDimensions, type ViewInstance } from 'react-native';
import Animated, { FadeIn, LinearTransition } from 'react-native-reanimated';
import { AudioLines, Check, Disc3, Drum, Guitar, Headphones, Mic2, Music2, Piano, Radio, Waves, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { filterOptionLabel } from '@packages/app-core/events/discoveryFilters';
import { DEFAULT_HOME_CITY, homeGenres } from '@packages/app-core/events/localHome';
import { chooseHomeLargeGenre, createHomeGenreDraft, homeGenreUpdate, HomeGenreSaveUnconfirmed, resolveLargeGenre, sameHomeGenres, toggleHomeGenre,
  type HomeGenrePreferences, type HomeGenreUpdate } from '@packages/app-core/events/homeGenrePreferences';
import { ActionButton } from '../ui/ActionButton';
import { AppSheet } from '../ui/AppSheet';
import { AppSheetScrollView } from '../ui/AppSheetScrollView';
import { Text } from '../ui/Text';
import { colors } from '../ui/theme';
import { useReducedMotionPreference } from '../ui/useReducedMotionPreference';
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

const tileMotion = LinearTransition.duration(250);
const tileEntrance = FadeIn.duration(230);

export function HomeMusic({ preferences, onEdit, onGenre, canExplore, editRef }: {
  preferences: HomeGenrePreferences; onEdit: () => void; onGenre: (id: string) => void; canExplore: boolean;
  editRef: React.Ref<ViewInstance>;
}) {
  const { copy } = usePreferences('copy'), { fontScale } = useWindowDimensions();
  const [width, setWidth] = useState(0);
  const reduced = useReducedMotionPreference();
  const { genres } = createHomeGenreDraft(preferences);
  const large = resolveLargeGenre({ genres, largeGenreId: preferences.largeGenreId });
  const arranged = large ? [...genres.filter(id => id !== large), large] : genres;
  const gap = 12;
  const small = Math.max(80, 28 + 44 * fontScale);
  const full = small * 2 + gap;
  const pair = Math.round(full * .78);
  const singleColumn = (width > 0 && width < 238) || fontScale > 1.4;
  const column = singleColumn ? width : (width - gap) / 2;
  const blockHeight = singleColumn ? arranged.length * (small + gap) - gap : arranged.length === 2 ? pair : arranged.length === 1 ? small : full;
  const motion = !reduced && Platform.OS !== 'web' ? tileMotion : undefined;
  return <View style={s.section} testID="home-music">
    <View style={s.headingRow}><Text accessibilityRole="header" style={s.header}>{copy(preferences.customized ? 'localHome.yourGenres' : 'localHome.music')}</Text>
      <Pressable ref={editRef} testID="home-genres-edit" accessibilityRole="button" onPress={onEdit} style={s.link}>
        <Text style={{ color: colors.accent }}>{copy('localHome.edit')}</Text>
      </Pressable>
    </View>
    {genres.length !== preferences.genres.length && <Text style={s.hint}>{copy('localHome.invalidGenres')}</Text>}
    <Animated.View layout={motion} onLayout={e => setWidth(e.nativeEvent.layout.width)}
      style={{ height: Math.max(0, blockHeight) }}>
      {width > 0 && arranged.map((id, index) => {
      const [Icon, tint, ink] = artwork[id] ?? [Music2, '#27272a', '#b8b8bd'];
      const featured = !singleColumn && id === large;
      const row = singleColumn ? index : large ? (featured ? 0 : index) : Math.floor(index / 2);
      const col = singleColumn ? 0 : large ? Number(featured) : index % 2;
      return <Animated.View key={id} layout={motion} entering={motion ? tileEntrance : undefined}
        style={{ position: 'absolute', top: row * (small + gap), left: col * (column + gap), width: column,
          height: featured ? full : !singleColumn && arranged.length === 2 ? pair : small }}>
        <Pressable accessibilityRole="button" accessibilityLabel={label(id, copy)}
          disabled={!canExplore} onPress={() => onGenre(id)} testID={'home-genre-' + id}
          style={[s.tile, { backgroundColor: tint }]}>
        <View pointerEvents="none" style={s.art}><Icon size={64} strokeWidth={1.3} color={ink} /></View>
        <Text numberOfLines={2} style={s.genreName}>{label(id, copy)}</Text>
      </Pressable></Animated.View>;
    })}</Animated.View>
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

export function HomeGenreEditor({ initial, current, save, onClose }: {
  initial: HomeGenrePreferences; current: HomeGenrePreferences;
  save: (preferences: HomeGenreUpdate) => Promise<HomeGenrePreferences>; onClose: () => void;
}) {
  const { copy } = usePreferences('copy'), safe = useSafeAreaInsets();
  const viewport = useWindowDimensions();
  const narrow = Math.min(520, viewport.width) < 330 || viewport.fontScale > 1.4;
  const [draft, setDraft] = useState(() => createHomeGenreDraft(initial));
  const [closing, setClosing] = useState(false), [saving, setSaving] = useState(false);
  const [error, setError] = useState<'saveError' | 'saveUnknown' | null>(null);
  const [confirmed, setConfirmed] = useState<HomeGenrePreferences | null>(null);
  const [atLimit, setAtLimit] = useState(false);
  const inFlight = useRef(false);
  const close = () => { if (!inFlight.current) setClosing(true); };
  useWebEscape(close);
  const update = homeGenreUpdate(draft, initial);
  const large = resolveLargeGenre(draft);
  useEffect(() => {
    if (confirmed && sameHomeGenres(current, confirmed)) setClosing(true);
  }, [confirmed, current]);
  const toggle = (id: string) => {
    if (inFlight.current || closing) return;
    setError(null);
    setAtLimit(draft.genres.length === 4 && !draft.genres.includes(id));
    setDraft(value => toggleHomeGenre(value, initial, id));
  };
  const submit = async () => {
    if (inFlight.current || closing || !update) return;
    inFlight.current = true;
    setSaving(true); setError(null); setAtLimit(false);
    try { setConfirmed(await save(update)); }
    catch (failure) {
      setError(failure instanceof HomeGenreSaveUnconfirmed ? 'saveUnknown' : 'saveError');
      inFlight.current = false; setSaving(false);
    }
  };
  return <AppSheet open closing={closing} dismissible={!saving && !closing} onClose={onClose} onRequestClose={close} contentSized
    maxSurfaceWidth={520} height={.86} testID="home-genres-sheet" label={copy('localHome.genresTitle')}
    footer={<View style={[s.footer, { paddingBottom: Math.max(safe.bottom, 14) }]}>
      {error && <Text accessibilityRole="alert" style={s.error}>{copy('localHome.' + error)}</Text>}
      <ActionButton testID="home-genres-save" title={copy('common.save')} tone={update ? 'primary' : 'secondary'}
        busy={saving} disabled={!update || closing} onPress={submit} />
    </View>}>
    <View style={s.sheetHeading}><Text accessibilityRole="header" style={s.header}>{copy('localHome.genresTitle')}</Text>
      <Pressable testID="home-genres-close" accessibilityRole="button" accessibilityLabel={copy('common.close')} disabled={saving || closing} onPress={close} style={s.close}>
        <X size={20} color={colors.text} />
      </Pressable></View>
    <View style={s.guide}>
      <View style={s.headingRow}><Text style={[s.choice, { flexShrink: 1 }]}>{copy('localHome.chooseGenres')}</Text>
        <Text style={s.hint}>{copy('localHome.selected', { count: draft.genres.length })}</Text></View>
      <View style={{ minHeight: 38 * viewport.fontScale }}>
        <Text accessibilityLiveRegion="polite" style={s.hint}>{atLimit ? copy('localHome.maximumGenres') : draft.genres.length < 2 ? copy('localHome.minimumGenres') : ''}</Text>
      </View>
    </View>
    <AppSheetScrollView enableFooterMarginAdjustment={false} contentContainerStyle={s.catalogContent}>
      {Array.from({ length: Math.ceil(homeGenres.length / (narrow ? 1 : 2)) }, (_, row) => {
        const columns = narrow ? 1 : 2;
        const ids = homeGenres.slice(row * columns, (row + 1) * columns);
        return <View key={row} style={s.optionRow}>
          {ids.map(id => {
            const selected = draft.genres.includes(id);
            return <Pressable key={id} testID={'home-choice-' + id} accessibilityRole="checkbox" accessibilityLabel={label(id, copy)}
              aria-checked={selected} accessibilityState={{ checked: selected }} disabled={saving || closing} onPress={() => toggle(id)}
              style={[s.option, { minHeight: Math.max(60, 40 * viewport.fontScale + 12) }, selected && s.selected]}>
              <Text numberOfLines={2} style={s.choice}>{label(id, copy)}</Text>
              <Check size={16} color={colors.accent} style={{ opacity: selected ? 1 : 0 }} />
            </Pressable>;
          })}
          {ids.length < columns && <View style={{ flex: 1 }} />}
        </View>;
      })}
      {large && <View testID="home-large-genres" accessibilityRole="radiogroup" accessibilityLabel={copy('localHome.largeCard')} style={s.largeSection}>
        <Text accessibilityRole="header" style={s.header}>{copy('localHome.largeCard')}</Text>
        <Text style={s.hint}>{copy('localHome.largeCardHint')}</Text>
        {draft.genres.map(id => <Pressable key={id} accessibilityRole="radio" aria-checked={id === large} accessibilityState={{ checked: id === large }}
          disabled={saving || closing} onPress={() => {
            if (inFlight.current || id === large) return;
            setDraft(value => chooseHomeLargeGenre(value, initial, id));
            setError(null);
          }}
          testID={'home-large-' + id} style={[s.option, s.radio, id === large && s.selected]}>
          <Text style={s.choice}>{label(id, copy)}</Text>
          <View style={[s.radioRing, id === large && s.radioActive]} />
        </Pressable>)}
      </View>}
    </AppSheetScrollView>
  </AppSheet>;
}

export function HomeCitySheet({ city, choose, onClose, status, retry }: {
  city: string | null; choose: (city: string) => void; onClose: () => void;
  status: string; retry: () => void;
}) {
  const { copy } = usePreferences('copy'), [closing, setClosing] = useState(false);
  const closingRef = useRef(false);
  const finish = (value?: string) => {
    if (closingRef.current) return;
    closingRef.current = true;
    if (value) choose(value);
    else if (!city) choose(DEFAULT_HOME_CITY);
    setClosing(true);
  };
  const close = () => finish();
  const closed = () => {
    // Backdrop taps and pan-down finish directly through AppSheet.onClose.
    if (!closingRef.current) {
      closingRef.current = true;
      if (!city) choose(DEFAULT_HOME_CITY);
    }
    onClose();
  };
  useEffect(() => {
    if (status === 'confirmed') setClosing(true);
  }, [status]);
  useWebEscape(close);
  return <AppSheet open closing={closing} onClose={closed} onRequestClose={close} maxSurfaceWidth={520}
    height={.52} contentSized testID="home-city-sheet" label={copy('localHome.chooseCity')}>
    <View style={s.sheetHeading}><Text accessibilityRole="header" style={s.header}>{copy('localHome.cityTitle')}</Text>
      <Pressable testID="home-city-close" accessibilityRole="button" accessibilityLabel={copy('common.close')} onPress={close} style={s.close}><X size={20} color={colors.text} /></Pressable>
    </View>
    <AppSheetScrollView contentContainerStyle={s.sheetContent}>
      {!city && <Text style={s.hint}>{copy('localHome.' + (status === 'loading' ? 'locating' : status))}</Text>}
      <View style={s.chips}><CityChoices city={city} onChoose={finish} /></View>
      {!city && <Text style={s.hint}>{copy('localHome.cityFallback')}</Text>}
      <ActionButton testID="home-city-retry" title={copy(status === 'loading' ? 'localHome.locating' : 'common.retry')}
        tone="ghost" size="compact" busy={status === 'loading'} onPress={retry} />
    </AppSheetScrollView>
  </AppSheet>;
}

const s = StyleSheet.create({
  section: { paddingHorizontal: 20, marginTop: 24, gap: 8 },
  headingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  header: { flex: 1, color: colors.text, fontSize: 18, fontWeight: '700' },
  link: { minHeight: 44, justifyContent: 'center' },
  tile: { flex: 1, padding: 14, justifyContent: 'flex-end',
    overflow: 'hidden', borderRadius: 18, borderCurve: 'continuous' },
  art: { position: 'absolute', right: -9, top: -4, opacity: .48, transform: [{ rotate: '-16deg' }] },
  genreName: { color: '#fff', fontSize: 17, fontWeight: '700' },
  sheetHeading: { paddingHorizontal: 22, flexDirection: 'row', alignItems: 'center' },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  sheetContent: { padding: 22, gap: 16 },
  hint: { color: colors.muted, fontSize: 14 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  guide: { paddingHorizontal: 22, paddingTop: 6, gap: 5 },
  catalogContent: { paddingHorizontal: 22, paddingBottom: 16, gap: 8 },
  optionRow: { flexDirection: 'row', gap: 8 },
  option: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6, borderRadius: 16, borderWidth: 1,
    borderColor: '#ffffff32', backgroundColor: '#ffffff08', paddingHorizontal: 12, paddingVertical: 6 },
  selected: { borderColor: colors.accent, backgroundColor: '#ff004415' },
  choice: { color: colors.text, fontSize: 14, fontWeight: '600', flexShrink: 1 },
  largeSection: { marginTop: 12, gap: 6 },
  radio: { flex: 0, minHeight: 44 },
  radioRing: { width: 16, height: 16, borderRadius: 8, borderWidth: 1, borderColor: colors.muted },
  radioActive: { borderColor: colors.accent, borderWidth: 5 },
  footer: { padding: 16, gap: 8 },
  error: { color: colors.danger, fontSize: 14 },
});
