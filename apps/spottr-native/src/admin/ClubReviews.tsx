import React, { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { randomUUID } from 'expo-crypto';
import { ChevronRight } from 'lucide-react-native';
import { VenueReviews, type ReviewBlock } from '@packages/app-core/admin/venues';
import { accountApi } from '../auth/AuthProvider';
import { Text } from '../ui/Text';
import { FormInput } from '../ui/FormInput';
import { colors } from '../ui/theme';
import { Action, Badge, Detail, Empty, styles } from './presentation/primitives';

export function ClubReviews({ ro, username }: { ro: boolean; username: string }) {
  const focused = useIsFocused();
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const model = useMemo(
    () =>
      new VenueReviews(
        {
          list: (status, city, cursor) =>
            accountApi('/admin/venues?' + new URLSearchParams({ status, city, cursor: cursor ?? '' })),
          cases: (cursor) => accountApi('/admin/venues/cases?' + new URLSearchParams({cursor:cursor??''})),
          candidates: (q) => accountApi('/venues?' + new URLSearchParams({ q })),
          decide: (body) => accountApi('/admin/venues', { method: 'POST', body }),
          uuid: randomUUID,
        },
        ro,
        username,
      ),
    [ro, username],
  );
  useSyncExternalStore(model.subscribe, model.snapshot, model.snapshot);
  useEffect(() => {
    if (!focused) return;
    void model.load();
    const sub =
      Platform.OS === 'android' &&
      BackHandler.addEventListener('hardwareBackPress', () => {
        if (model.screen === 'list') return false;
        model.back();
        return true;
      });
    return () => {
      if (sub) sub.remove();
      model.stop();
    };
  }, [model, focused]);
  const screen = model.screen;
  useEffect(() => {
    scroll.current?.scrollTo({ y: 0, animated: false });
  }, [screen, model]);
  return (
    <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={s.shell}>
      {model.busy && (
        <ActivityIndicator color={colors.accent} accessibilityLabel={ro ? 'Se încarcă' : 'Loading'} />
      )}
      {model.blocks().map((block, i) => (
        <Block key={screen + block.kind + i} b={block} busy={model.busy} />
      ))}
    </ScrollView>
  );
}

function Block({ b, busy }: { b: ReviewBlock; busy: boolean }) {
  switch (b.kind) {
    case 'tabs':
      return (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {b.tabs.map((tab, i) => (
            <Pressable
              key={tab.label}
              accessibilityRole="tab"
              accessibilityState={{ selected: b.selected === i }}
              onPress={tab.press}
              disabled={busy}
              style={[s.tab, i === b.selected && s.selected]}
            >
              <Text style={styles.actionText}>{tab.label}</Text>
            </Pressable>
          ))}
        </ScrollView>
      );
    case 'filter':
      return (
        <View style={styles.row}>
          <FormInput
            style={{ flex: 1, minWidth: 0 }}
            placeholder={b.label}
            accessibilityLabel={b.label}
            value={b.value}
            editable={!busy}
            onChangeText={b.change}
            returnKeyType="search"
            onSubmitEditing={b.apply.press}
          />
          <Action title={b.apply.label} disabled={busy} onPress={b.apply.press} />
        </View>
      );
    case 'input':
      return (
        <View style={{ gap: 6 }}>
          <Text style={styles.body}>{b.label}</Text>
          <FormInput accessibilityLabel={b.label} editable={!busy} value={b.value} onChangeText={b.change} />
        </View>
      );
    case 'buttons':
      return (
        <View style={s.wrap}>
          {b.buttons.map((button) => (
            <Action
              key={button.label}
              title={button.label}
              disabled={busy}
              onPress={button.press}
              primary={button.primary}
              danger={button.danger}
            />
          ))}
        </View>
      );
    case 'row':
      return (
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={b.press}
          style={({ pressed }) => [styles.card, s.row, pressed && { opacity: 0.7 }]}
        >
          <View style={{ flex: 1, gap: 5 }}>
            <View style={s.wrap}>
              <Text style={styles.heading}>{b.name}</Text>
              <Badge text={b.status} />
            </View>
            <Text style={styles.body}>{b.note}</Text>
            <Text style={styles.body}>{b.detail}</Text>
          </View>
          <ChevronRight size={18} color={colors.muted} />
        </Pressable>
      );
    case 'facts':
      return (
        <View style={styles.card}>
          {b.values.map(([label, value]) =>
            value ? <Detail key={label} label={label} value={value} /> : null,
          )}
        </View>
      );
    case 'empty':
      return <Empty title={b.text} />;
    case 'title':
      return (
        <Text accessibilityRole="header" style={styles.title}>
          {b.text}
        </Text>
      );
    default:
      return (
        <Text
          selectable
          accessibilityRole={b.kind === 'error' ? 'alert' : undefined}
          style={[
            styles.body,
            b.kind === 'error' && styles.error,
            b.kind === 'success' && { color: colors.success },
          ]}
        >
          {b.text}
        </Text>
      );
  }
}
const s = StyleSheet.create({
  shell: { padding: 18, gap: 14, width: '100%', maxWidth: 960, alignSelf: 'center' },
  row: { flexDirection: 'row', alignItems: 'center' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  tab: {
    backgroundColor: colors.surface,
    minHeight: 44,
    borderRadius: 24,
    paddingHorizontal: 14,
    justifyContent: 'center',
  },
  selected: { backgroundColor: colors.action },
});
