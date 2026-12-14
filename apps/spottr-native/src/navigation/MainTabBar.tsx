import { MAIN_TAB_NAMES, PROFILE_TAB_INDEX } from '@packages/app-core/navigation/mainTabs';
import React, {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useCallback,
  useMemo,
  startTransition,
} from "react";
import {
  getFocusedRouteNameFromRoute,
  useIsFocused,
  StackActions,
  CommonActions,
  type NavigationContainerRefWithCurrent,
  type NavigationState,
} from "@react-navigation/native";
import type { BottomTabBarProps } from "@react-navigation/bottom-tabs";
import { Platform, View } from 'react-native';
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { runOnUI, useSharedValue } from 'react-native-reanimated';
import { useAuth } from "../auth/AuthProvider";
import { TabBar } from "./TabBar";
import type { RootParamList } from "./types";
import { useTabIndicator, type TabGestureCommand, type TabIndicatorMotion } from "./useTabIndicator";
import { withTabTravel } from './tabCapsuleSpring';
import { createTabCommitScheduler, createTabSelectionQueue } from './tabSelectionQueue';
import type { TabIndicatorTimeline } from "./tabIndicatorTimeline";
import { NavbarScrollContext } from './useNavbarScroll';
import { isProfileWorkspace, profileHomeScreen } from './profileStackRouter';

type TabBridge = React.RefObject<BottomTabBarProps | null>;
const Context = createContext<{
  bridge: TabBridge;
  navigation: NavigationContainerRefWithCurrent<RootParamList>;
  tabState: BottomTabBarProps["state"];
  activeIndex: number;
  select: (screen: string, gestureId?: number) => void;
  motion: TabIndicatorMotion;
} | null>(null);

/** Keep the real tab event emitter, including repeated-tab pop/scroll behavior. */
export function MainTabBarRegistration(props: BottomTabBarProps) {
  const { bridge } = useContext(Context)!;
  useLayoutEffect(() => {
    bridge.current = props;
    return () => {
      if (bridge.current === props) bridge.current = null;
    };
  }, [bridge, props]);
  const route = props.state.routes[props.state.index];
  const profileScreen = route?.name === "Profile"
    ? getFocusedRouteNameFromRoute(route)
    : undefined;
  if (profileScreen === "Dashboard" || profileScreen==="Admin") return null;
  if (Platform.OS === 'ios') {
    // All tab roots share one bar and one set of native recognizers.
    // Search and account pages are pushed above Tabs, carrying this whole
    // source screen (including its navbar) through the native back transition.
    return <View testID="tabs-navbar-host" collapsable={false}
      pointerEvents="box-none"
      style={{ position: 'absolute', inset: 0, display: 'flex' }}>
      <MainTabBar />
    </View>;
  }
  // These account pages have their own Back control. Keep the tab bridge and
  // shared indicator state alive so returning to Profile restores its navbar.
  if (profileScreen && ["Tickets", "Orders", "SavedEvents"].includes(profileScreen))
    return null;
  return <MainTabBar />;
}

const initialTabs: BottomTabBarProps["state"] = {
  stale: false,
  type: "tab",
  key: "main-tabs",
  index: 0,
  routeNames: [...MAIN_TAB_NAMES],
  history: [],
  preloadedRouteKeys: [],
  routes: [...MAIN_TAB_NAMES].map((name) => ({
    key: "main-" + name,
    name,
  })),
};

function currentLocation(state: NavigationState | undefined) {
  const route = state?.routes[state.index];
  const tabs = route?.name === "Tabs" ? route.state : undefined;
  return `${route?.key}:${tabs?.routes[tabs.index ?? 0]?.key}`;
}

/** Shared selection and motion persist while UIKit carries each scene's bar
 * beneath the pushed screen, including throughout interactive back gestures. */
export function MainTabBarProvider({
  navigation,
  state,
  children,
}: {
  navigation: NavigationContainerRefWithCurrent<RootParamList>;
  state: NavigationState | undefined;
  children: React.ReactNode;
}) {
  const bridge = useRef<BottomTabBarProps | null>(null);
  const { user, ready } = useAuth('account');
  const [pendingProfile, setPendingProfile] = useState<string | null>(null);
  const focused =
    state?.routes
      .slice(0, state.index + 1)
      .reverse()
      .find((route) => ["Tabs", "Dashboard", "Scanner", "Admin"].includes(route.name))
      ?.name ?? "Tabs";
  // Dashboard shortcuts may open another Tabs route (e.g. directly to Tickets).
  // Read the closest active instance, never an older Home route below it.
  const tabs = state?.routes
    .slice(0, state.index + 1)
    .reverse()
    .find((route) => route.name === "Tabs")?.state;
  const tabState =
    tabs?.type === "tab" ? (tabs as BottomTabBarProps["state"]) : initialTabs;

  const top = state?.routes[state.index];
  const profileSignIn = Platform.OS === 'ios' && top?.name === 'Auth'
    && (top.params as RootParamList['Auth'] | undefined)?.returnTab === 'Profile';
  const activeIndex =
    pendingProfile !== null || focused !== "Tabs" || profileSignIn ? PROFILE_TAB_INDEX : tabState.index;
  const accountRoute = tabState.routes[tabState.index];
  const accountScreen = accountRoute?.name === 'Profile' ? getFocusedRouteNameFromRoute(accountRoute) : undefined;
  const accountList = Platform.OS !== 'ios' && accountScreen && ['Tickets', 'Orders', 'SavedEvents'].includes(accountScreen);
  const showPersistentBar = !!top && (['Tabs', 'Scanner', 'CheckoutReturn'].includes(top.name) && !(top.name==='Tabs'&&accountScreen==='Admin')
    || top.name === 'Event' && (top.params as RootParamList['Event'] | undefined)?.presentation !== 'page');
  const mainNavbarInteractive = showPersistentBar && !(top?.name === 'Tabs' && accountList);
  const compact = useSharedValue(0);
  const touchRevision = useRef(0);
  const onBarTouch = useCallback(() => { touchRevision.current++; }, []);
  const scrollController = useMemo(() => ({ compact, touchRevision, onTouch: onBarTouch }), [compact, onBarTouch]);
  const profileOwner = `${user?.id ?? ''}:${user?.role ?? ''}`;
  const previousOwner = useRef(profileOwner);

  useLayoutEffect(() => {
    if (previousOwner.current === profileOwner) return;
    if (!navigation.isReady()) return;
    previousOwner.current = profileOwner;
    const root = navigation.getRootState() as NavigationState & { preloadedRoutes?: NavigationState['routes'] };
    if (!root?.preloadedRoutes?.some(route => isProfileWorkspace(route.name))) return;
    const next = { ...root, preloadedRoutes: root.preloadedRoutes.filter(route => !isProfileWorkspace(route.name)) };
    navigation.dispatch(CommonActions.reset(next));
  }, [profileOwner, navigation, state?.key]);

  const prepareProfile = useCallback(() => {
    // iOS prepares the role workspace in the Profile tab itself. Preloading a
    // root-stack copy would mount a second panel and a second glass navbar.
    if (Platform.OS === 'ios' || !ready || !user) return;
    const target = user.role === 'admin' ? 'Admin' : user.role === 'organizer' ? 'Dashboard' : null;
    if (!navigation.isReady()) return;
    if (target) {
      const root = navigation.getRootState() as NavigationState & { preloadedRoutes?: NavigationState['routes'] };
      if (!root.routes.some(route => route.name === target) && !root.preloadedRoutes?.some(route => route.name === target)) navigation.preload(target);
    } else bridge.current?.navigation.preload('Profile');
  }, [ready, profileOwner, navigation]);

  useEffect(() => {
    if (Platform.OS === 'ios') return;
    if (!ready || !user) return;
    // Prepare the first profile while idle. After a workspace is dismissed,
    // profileStackRouter prepares a fresh native screen for its next visit.
    const idle = requestIdleCallback(() => {
      startTransition(prepareProfile);
    });
    return () => cancelIdleCallback(idle);
  }, [prepareProfile, ready, profileOwner, navigation, state?.key]);

  const selectRoute = (screen: string) => {
    // Native gesture callbacks can already be queued when the bar is covered.
    if (Platform.OS === 'ios' && !mainNavbarInteractive) return false;
    const root = navigation.getRootState();
    const current = root?.routes[root.index]?.name;
    setPendingProfile(null);
    // The persisted session is verified asynchronously. A first tap must not
    // commit to the consumer profile before the organizer's role is known.
    if (screen === "Profile" && !ready) {
      setPendingProfile(currentLocation(root));
      return true;
    }
    if (
      screen === "Profile" &&
      Platform.OS !== 'ios' &&
      (user?.role === "organizer" || user?.role === "admin")
    ) {
      const target = user.role === "admin" ? "Admin" : "Dashboard";
      if (current === target) return true;
      const existing = root?.routes.find(route => route.name === target);
      const cached = (root as NavigationState & { preloadedRoutes?: NavigationState['routes'] })?.preloadedRoutes?.find(route => route.name === target);
      if (existing) navigation.dispatch(StackActions.popTo(target, existing.params));
      else navigation.dispatch(CommonActions.navigate(target, cached?.params));
      return true;
    }
    const actualTabs = bridge.current;
    if (current === "Tabs" && actualTabs) {
      // UIKit can deliver another tab selection before React renders the first.
      // Read the navigator's current state rather than the last rendered bar.
      const currentTabState = actualTabs.navigation.getState();
      // A late tap from the participant bar must not leave the Studio.
      const currentTab = currentTabState.routes[currentTabState.index];
      if (currentTab?.name === 'Profile' && getFocusedRouteNameFromRoute(currentTab) === 'Dashboard') return false;
      const route = currentTabState.routes.find(
        (item) => item.name === screen,
      );
      if (!route) return false;
      const event = actualTabs.navigation.emit({
        type: "tabPress",
        target: route.key,
        canPreventDefault: true,
      });
      // A guest has no account page to render. Open the existing root Auth
      // screen directly instead of committing Profile, mounting its spinner
      // and letting its focus effect trigger a second native navigation.
      if (Platform.OS === 'ios' && screen === 'Profile' && !user && !event.defaultPrevented) {
        navigation.navigate('Auth', { returnTab: 'Profile' });
        return true;
      }
      const workspace = profileHomeScreen(user?.role);
      const returnToWorkspace = Platform.OS === 'ios' && screen === 'Profile'
        && workspace !== 'ProfileHome' && getFocusedRouteNameFromRoute(route) === 'ProfileHome';
      if (
        !event.defaultPrevented &&
        (currentTabState.routes[currentTabState.index]?.key !== route.key || returnToWorkspace)
      ) {
        actualTabs.navigation.navigate(route.name, returnToWorkspace ? { screen: workspace } : route.params);
      }
      return !event.defaultPrevented;
    }
    const params =
      screen === "Profile"
        ? (Platform.OS === 'ios' ? undefined : { screen: "ProfileHome" })
        : screen === "Friends"
          ? { screen: "FriendsHome" }
          : undefined;
    navigation.dispatch(StackActions.popTo("Tabs", { screen, params }));
    return true;
  };

  const { motion, select } = useTabBarMotion(activeIndex, profileOwner, selectRoute);

  useEffect(() => {
    if (pendingProfile === null) return;
    // Leaving through another control while the session loads cancels the tap.
    if (currentLocation(navigation.getRootState()) !== pendingProfile) {
      setPendingProfile(null);
    } else if (ready) select("Profile");
  }, [pendingProfile, ready, user?.role, state]);

  const value = useMemo(() => ({ bridge, navigation, tabState, activeIndex, select, motion }),
    [navigation, tabState, activeIndex, select, motion]);
  return (
    <Context.Provider value={value}>
      <NavbarScrollContext.Provider value={scrollController}>
        {children}
      </NavbarScrollContext.Provider>
    </Context.Provider>
  );
}

/** Isolated instances keep the same gesture queue and spring in both workspaces.
 * A Studio selection must never move the participant's hidden indicator. */
export function useTabBarMotion(activeIndex: number, profileOwner: string, selectRoute: (screen: string) => boolean) {
  const [itemWidth, measure] = useState(0);
  const timeline = useRef<TabIndicatorTimeline | null>(null);
  const gestureCommand = useSharedValue<TabGestureCommand>({ id: 0, index: 0, pending: false, acknowledgedId: 0 });
  const [acknowledged, acknowledge] = useState(0);
  const position = useTabIndicator(activeIndex, itemWidth, true, { command: gestureCommand, acknowledged });
  const interaction = useSharedValue(0);
  const latestSelection = useRef({ selectRoute, activeIndex, itemWidth });
  latestSelection.current = { selectRoute, activeIndex, itemWidth };
  const selectionQueue = useMemo(() => {
    const scheduler = createTabCommitScheduler();
    return createTabSelectionQueue<{ screen: string; id: number }>(request => {
      const current = latestSelection.current;
      let accepted = true;
      // The touch already started its spring on the UI thread. React can yield
      // while preparing the destination instead of synchronously rendering the
      // whole page at the same priority as the touch. No timer or spring change.
      startTransition(() => {
        accepted = current.selectRoute(request.screen);
        acknowledge(request.id);
      });
      const rollbackTarget = current.activeIndex * current.itemWidth;
      if (!accepted) runOnUI(() => {
        if (gestureCommand.value.id !== request.id) return;
        gestureCommand.value = { ...gestureCommand.value, pending: false, acknowledgedId: request.id };
        position.value = withTabTravel(rollbackTarget);
      })();
    }, scheduler.schedule, scheduler.cancel);
  }, [gestureCommand, position]);
  useEffect(() => () => selectionQueue.clear(), [selectionQueue]);
  useEffect(() => {
    selectionQueue.clear();
    if (Platform.OS === 'ios') runOnUI(() => { gestureCommand.value = { ...gestureCommand.value, pending: false, acknowledgedId: gestureCommand.value.id }; })();
  }, [profileOwner, selectionQueue, gestureCommand]);
  const select = useCallback((screen: string, gestureId?: number) => {
    if (Platform.OS === 'ios' && gestureId !== undefined) {
      selectionQueue.select({ screen, id: gestureId });
      return true;
    }
    if (Platform.OS === 'ios') {
      selectionQueue.clear();
      runOnUI(() => { gestureCommand.value = { ...gestureCommand.value, pending: false, acknowledgedId: gestureCommand.value.id }; })();
    }
    return latestSelection.current.selectRoute(screen);
  }, [selectionQueue, gestureCommand]);

  // Acknowledging a touch updates the shared spring, not the glass hierarchy.
  // Keep this context stable until the actual route or measured geometry changes.
  const motion = useMemo(() => ({ position, itemWidth, measure, timeline, interaction, gestureCommand }),
    [position, itemWidth, measure, interaction, gestureCommand]);
  return { motion, select };
}

/** Scene-local placement lets the real native transition reveal the whole page. */
export function SceneMainTabBar() {
  return <MainTabBar />;
}

export function MainTabBar({ interactionEnabled = true }: { interactionEnabled?: boolean }) {
  const { bridge, navigation, tabState, activeIndex, select, motion } =
    useContext(Context)!;
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const measuredWidth = useRef(0);
  const measure = useCallback((width: number) => {
    if (width <= 0) return;
    measuredWidth.current = width;
    if (focused) motion.measure(width);
  }, [focused, motion.measure]);
  const indicatorMotion = useMemo(() => ({ ...motion, measure }), [motion, measure]);
  useLayoutEffect(() => {
    if (focused && measuredWidth.current > 0) motion.measure(measuredWidth.current);
  }, [focused, motion.measure]);
  return (
    <TabBar
      interactionEnabled={interactionEnabled && (Platform.OS !== 'ios' || focused)}
      state={tabState}
      navigation={
        bridge.current?.navigation ??
        (navigation as unknown as BottomTabBarProps["navigation"])
      }
      descriptors={bridge.current?.descriptors ?? {}}
      insets={insets}
      activeIndex={activeIndex}
      onSelectTab={select}
      indicatorMotion={indicatorMotion}
    />
  );
}
