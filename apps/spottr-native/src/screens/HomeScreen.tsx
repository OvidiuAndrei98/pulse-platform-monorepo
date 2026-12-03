import React, { useEffect } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { usePreferences } from '../usePreferences';
import { useAuth } from '../auth/AuthProvider';
import type { RootParamList } from '../navigation/types';
import { NotificationsBell } from '../notifications/NotificationsBell';
import { ActionIcon } from '../ui/ActionIcon';
import { GlassPressable } from '../ui/GlassPressable';
import { GlassButtonGroup } from '../ui/GlassButtonGroup';
import { MotionPressable as Pressable } from '../ui/MotionPressable';
import { Logo } from '../ui/Logo';
import { Text } from '../ui/Text';
import { colors } from '../ui/theme';
import { LocalHomeScreen } from './LocalHomeScreen';

const guests = [
  "Party Crasher",
  "Night Owl",
  "Anonymous Raver",
  "Creature of the Night",
];
function HomeActivity() {
  const focused = useIsFocused();
  const { user, ready } = useAuth('account');
  const navigation = useNavigation<NativeStackNavigationProp<RootParamList>>();
  // Prepare native inputs, recent searches and image views before the push.
  // A visited screen is never demoted to preloaded (RNScreens forbids 2 → 0).
  useEffect(() => {
    if (!focused || Platform.OS !== 'ios') return;
    const idle = requestIdleCallback(() => {
      let root = navigation;
      for (let parent = root.getParent<typeof navigation>(); parent; parent = root.getParent<typeof navigation>()) root = parent;
      const state = root.getState();
      for (const name of ready && !user ? ['Search', 'Auth'] as const : ['Search'] as const) {
        if (!state.routeNames.includes(name) || state.routes.some(route => route.name === name)
          || state.preloadedRoutes.some(route => route.name === name)) continue;
        // The actual opening supplies its own destination (Profile, tickets,
        // safety, etc.); preparation must not leak a default return route.
        if (name === 'Auth') root.preload('Auth');
        else root.preload('Search');
      }
    });
    return () => cancelIdleCallback(idle);
  }, [focused, navigation, ready, user?.id]);
  return null;
}

export function HomeScreen() {
  return <LocalHomeScreen header={<HomeHeader />} activity={<HomeActivity />} />;
}

function HomeHeader({ day = new Date().getDate() }: { day?: number }) {
  const { copy } = usePreferences('copy');
  const navigation = useNavigation<NativeStackNavigationProp<RootParamList>>();
  return <>
    <View style={s.header}>
      <Logo size={32} />
      <GlassButtonGroup testID="home-header-actions"><HomeNotifications />
        <GlassPressable fallback={Pressable} testID="home-search" accessibilityLabel={copy('search.open')}
          accessibilityRole="button" onPress={() => navigation.navigate('Search')} style={s.search}>
          <ActionIcon name="search" size={16} color={colors.accent} />
        </GlassPressable>
      </GlassButtonGroup>
    </View>
    <HomeGreeting day={day} />
  </>;
}
function HomeGreeting({day}:{day:number}) {
  const {user,ready}=useAuth('account'),{copy}=usePreferences('copy');
  return <Text style={s.greeting}>{ready?copy('home.hello',{name:user?.username||guests[day%4]!}):copy('common.loading')}</Text>;
}
function HomeNotifications() {
  const {user}=useAuth('account');
  return user?<NotificationsBell key={user.id}/>:null;
}
const s = StyleSheet.create({
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
  },
  search: {
    height: 40,
    width: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#ffffff26",
    backgroundColor: "#ffffff0f",
    alignItems: "center",
    justifyContent: "center",
  },
  greeting: {
    color: colors.text,
    fontSize: 20,
    fontWeight: "600",
    lineHeight: 28,
  },
});
