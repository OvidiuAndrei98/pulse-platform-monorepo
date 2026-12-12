import { EventFeedScreen } from "./feed/EventFeedScreen";
import { isOutingId } from "@packages/app-core/outings/model";
import { TicketTransfersScreen } from "./outings/TicketTransfersScreen";
import { AppFontsReadyContext, Text } from "./ui/Text";
import { captureAppError, diagnosticScreen } from "./diagnostics/runtime";
import React, { useCallback, useEffect, useId, useState } from "react";
import { AppState, Platform, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import {
  DarkTheme,
  useFocusEffect,
  useNavigation,
  useRoute,
  NavigationContainer,
  useNavigationContainerRef,
  ThemeProvider,
  getStateFromPath,
  type LinkingOptions,
  type PathConfig,
  type NavigationState,
  type RouteProp,
} from "@react-navigation/native";
import {
  createNativeStackNavigator,
  type NativeStackNavigationProp,
  type NativeStackScreenProps,
  type NativeStackNavigationOptions,
} from "@react-navigation/native-stack";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { QueryClientProvider, focusManager } from "@tanstack/react-query";
import { StatusBar } from "expo-status-bar";
import {
  useFonts,
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  Inter_800ExtraBold,
  Inter_900Black,
} from "@expo-google-fonts/inter";
import { PreferencesProvider } from "./PreferencesProvider";
import { usePreferences } from "./usePreferences";
import { InterfaceProvider } from "./ui/InterfaceProvider";
import { queryClient } from "./data/queries";
import {
  SceneMainTabBar,
  MainTabBarProvider,
  MainTabBarRegistration,
} from "./navigation/MainTabBar";
import {
  accountLinkOrigin,
  accountPagePaths,
  openAccountPage,
} from "./navigation/accountNavigation";
import {
  nativeProfilePaths,
  profileHomeScreen,
  profileStackRouter,
  profileTabRouter,
} from "./navigation/profileStackRouter";
import { PersistentTabScenes } from "./navigation/PersistentTabScenes";
import type {
  FriendsParamList,
  ProfileParamList,
  RootParamList,
  TabsParamList,
} from "./navigation/types";
import { DiscoveryScreen } from "./screens/DiscoveryScreen";
import { HomeScreen } from "./screens/HomeScreen";
import { SearchScreen } from "./screens/SearchScreen";
import { NotificationsScreen } from "./notifications/NotificationsScreen";
import { PublicProfileScreen } from "./screens/PublicProfileScreen";
import { EventScreen } from "./screens/EventScreen";
import { FriendsScreen, FriendsManageScreen } from "./screens/FriendsScreen";
import { ProfileScreen } from "./screens/ProfileScreen";
import {
  SavedEventsScreen,
  TicketsScreen,
  OrdersScreen,
} from "./screens/AccountListScreen";
import { AuthScreen } from "./screens/AuthScreen";
import { CheckoutScreen } from "./screens/CheckoutScreen";
import { CheckoutReturnScreen } from "./screens/CheckoutReturnScreen";
import { PaymentRecovery } from "./checkout/PaymentRecovery";
import { PushProvider, PushNavigation } from "./notifications/PushProvider";
import { TicketCacheSync } from "./data/useTickets";
import { isStripeReturnURL } from "./checkout/nativePayment";
import { paymentBrowserActive } from "./checkout/paymentBrowser";
import { NATIVE_CHECKOUT_RETURN } from "@packages/app-core/checkout/nativeReturn";
import { AuthProvider, useAuth } from "./auth/AuthProvider";
import { LegalScreen } from "./screens/LegalScreen";
import { OutingsScreen } from "./outings/OutingsScreen";
import { GroupsScreen, FriendGroupScreen } from "./groups/GroupsScreen";
import { GroupOutingScreen } from "./groups/GroupOutingScreen";
import { GroupInfoScreen } from "./groups/GroupInfoScreen";
import { GroupCollectionsScreen } from "./groups/GroupCollectionsScreen";
import {
  GroupEventPickerScreen,
  GroupNewOutingScreen,
} from "./groups/GroupEventPickerScreen";
import {
  DashboardScreen,
  type DashboardScreenProps,
} from "./dashboard/DashboardScreen";
import { StudioFlow } from "./studio/StudioFlow";
import { FlowStaff } from "./studio/FlowStaff";
import { QuickScannerScreen } from "./scanner/QuickScannerScreen";
import { AdminScreen } from "./admin/AdminScreen";
import { PublicProfileTabBar } from "./navigation/PublicProfileTabBar";
import { nativePath } from "./navigation/links";
import { WEB_URL } from "./config";
import { APP_LINK_PREFIXES } from "./config.shared";
import { organizerBrowserActive } from "./dashboard/organizerBrowser";
import { NATIVE_ORGANIZER_RETURN } from "@packages/app-core/checkout/organizerReturn";
import { Button, styles } from "./ui/common";
import { FormKeyboardProvider } from "./ui/KeyboardForms";
import { Logo } from "./ui/Logo";
import { colors } from "./ui/theme";
import { ScannerHistoryScreen } from "./scanner/ScannerHistoryScreen";
import { WardrobeScreen } from "./wardrobe/WardrobeScreen";
import { ToastProvider } from "./ui/ToastProvider";

const Root = createNativeStackNavigator<RootParamList>();
const Purchase = createNativeStackNavigator<RootParamList>();
const Tabs = createBottomTabNavigator<TabsParamList>();
const Profile = createNativeStackNavigator<ProfileParamList>();
const Friends = createNativeStackNavigator<FriendsParamList>();
// Search, Checkout and scan history use UIKit push/pop and its interactive Back gesture.
// Leave fullScreenGestureEnabled unset: iOS chooses its own native behavior
// (edge swipe on older iOS, content swipe on newer iOS). Forcing it on older
// versions would select the library's custom full-screen transition.
const nativeBackOptions = {
  animation: Platform.OS === "ios" ? "default" : "slide_from_right",
  gestureEnabled: true,
  gestureDirection: "horizontal",
  animationMatchesGesture: false,
} satisfies NativeStackNavigationOptions;
const theme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    primary: colors.accent,
    background: colors.bg,
    card: colors.surface,
    text: colors.text,
    border: colors.line,
  },
};
const linking: LinkingOptions<RootParamList> = {
  prefixes: ["spottr-native://", WEB_URL, ...APP_LINK_PREFIXES],
  filter: (url) =>
    !isStripeReturnURL(url) &&
    !url.startsWith("spottr-native://auth/google/callback") &&
    !(paymentBrowserActive() && url.startsWith(NATIVE_CHECKOUT_RETURN)) &&
    !(organizerBrowserActive() && url.startsWith(NATIVE_ORGANIZER_RETURN)),
  getStateFromPath: (path, options) => {
    // React Navigation preserves the parsed route.path in browser history.
    // Keep it absolute: a relative group URL is otherwise appended again on
    // each state update and browser Back can no longer restore that route.
    const state = accountLinkOrigin(
      getStateFromPath("/" + nativePath(path), options),
    );
    return state
      ? {
          ...state,
          routes: state.routes.map((route) =>
            route.name === "Event"
              ? { ...route, params: { ...route.params, presentation: "page" } }
              : route,
          ),
        }
      : undefined;
  },
  config: {
    initialRouteName: "Tabs",
    screens: {
      Tabs: {
        screens: {
          Home: "",
          Explore: "events",
          Friends: {
            screens: {
              FriendsHome: "friends",
              FriendsManage: "users/me/friends",
            },
          },
          Feed: "feed",
          Profile: (Platform.OS === "ios"
            ? { screens: nativeProfilePaths }
            : {
                initialRouteName: "ProfileHome",
                screens: {
                  ProfileHome: { path: "users/me", alias: ["profile"] },
                  ...accountPagePaths,
                },
              }) as PathConfig<ProfileParamList>,
        },
      },
      Event: "events/:id",
      Search: "search",
      Notifications: "notifications",
      Groups: {
        path: "groups",
        parse: { eventId: String, new: (value) => value === "1" },
      },
      FriendGroup: "groups/:id",
      GroupOuting: "groups/:groupId/outings/:planId",
      GroupInfo: "groups/:groupId/info",
      GroupOutings: "groups/:groupId/outings",
      GroupSharedEvents: "groups/:groupId/events",
      GroupEventPicker: "groups/:groupId/events/select",
      GroupNewOuting: "groups/:groupId/outings/new",
      ...(Platform.OS === "ios" ? accountPagePaths : {}),
      PublicProfile: "users/:id",
      SafetyGroup: "events/:eventId/group",
      Outings: {
        path: "outings",
        parse: {
          plan: String,
          ticket: String,
          event: String,
          new: (value) => value === "1",
        },
      },
      TicketTransfers: { path: "ticket-transfers", parse: { ticket: String } },
      ...(Platform.OS !== "ios"
        ? { Dashboard: "dashboard/:section?", Admin: "admin" }
        : {}),
      Scanner: "ticket-validation",
      ScannerHistory: "ticket-validation/:eventId/history",
      Wardrobe: "wardrobe",
      QuickScanner: "scan",
      Legal: "legal/:document",
      Auth: {
        path: "login",
        parse: {
          mode: (value) =>
            ["login", "register", "forgot", "reset"].includes(value)
              ? value
              : "login",
          returnDashboard: (value) => value === "true",
          returnScanner: (value) => value === "true",
        },
      },
      CheckoutReturn: "checkout/return",
    },
  },
};
// Navigation still updates its scene/focus providers, but unchanged screen
// props must not rebuild whole lists/forms during the indicator's travel.
// Context subscriptions and query updates inside each screen remain live.
const StableHomeScreen = React.memo(HomeScreen);
const StableDiscoveryScreen = React.memo(DiscoveryScreen);
const StableProfileScreen = React.memo(ProfileScreen);
function Home() {
  return <StableHomeScreen />;
}
function Explore() {
  return <StableDiscoveryScreen />;
}
function ProfileNavigator() {
  if (Platform.OS === "ios") return <NativeProfileNavigator />;
  return (
    <Profile.Navigator
      initialRouteName="ProfileHome"
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.bg },
      }}
    >
      <Profile.Screen name="ProfileHome" component={StableProfileScreen} />
      <Profile.Screen name="SavedEvents" component={SavedEventsScreen} />
      <Profile.Screen name="Tickets" component={TicketsScreen} />
      <Profile.Screen name="Orders" component={OrdersScreen} />
    </Profile.Navigator>
  );
}
function NativeProfileNavigator() {
  const { user, ready } = useAuth("account");
  // MainTabs owns the account's navigationKey. A React key here alone would
  // remount the component but rehydrate the previous account's nested route.
  if (!ready) return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
  return (
    <Profile.Navigator
      initialRouteName={profileHomeScreen(user?.role)}
      screenOptions={{
        headerShown: false,
        animation: "none",
        contentStyle: { backgroundColor: colors.bg },
      }}
    >
      <Profile.Screen name="ProfileHome" component={StableProfileScreen} />
      <Profile.Screen name="Dashboard" component={ProfileDashboardRoute} options={{ gestureEnabled: false }} />
      <Profile.Screen name="Admin" component={ProfileAdminRoute} />
    </Profile.Navigator>
  );
}
function FriendsNavigator() {
  return (
    <Friends.Navigator
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.bg },
      }}
    >
      <Friends.Screen name="FriendsHome" component={FriendsScreen} />
      <Friends.Screen name="FriendsManage" component={FriendsManageScreen} />
    </Friends.Navigator>
  );
}
function MainTabs() {
  const { t } = usePreferences("copy");
  const { user } = useAuth("account");
  return (
    <PersistentTabScenes>
      <Tabs.Navigator
        // PersistentTabScenes parks inactive iOS pages without removing their
        // native glass or reordering the hierarchy while the capsule travels.
        // Pushed pages still use the native root stack above the complete tab.
        detachInactiveScreens={Platform.OS !== "ios"}
        tabBar={(props) => <MainTabBarRegistration {...props} />}
        screenOptions={{
          headerShown: false,
          animation: "none",
          sceneStyle: { backgroundColor: colors.bg },
          freezeOnBlur: false,
          lazy: Platform.OS !== "ios",
        }}
      >
        <Tabs.Screen
          name="Home"
          component={Home}
          options={{ title: t("home") }}
        />
        <Tabs.Screen
          name="Explore"
          component={Explore}
          options={{ title: t("explore") }}
        />
        <Tabs.Screen
          name="Friends"
          component={FriendsNavigator}
          options={{ title: "Friends" }}
        />
        <Tabs.Screen
          name="Feed"
          component={EventFeedScreen}
          options={{ title: "Feed" }}
        />
        <Tabs.Screen
          name="Profile"
          // Only the native Profile stack contains role-specific workspaces.
          // On web this key would discard a cold Tickets/Orders deep link when
          // hydration changes guest into the saved account. Private queries and
          // preloaded admin routes still reset at every account change.
          navigationKey={
            Platform.OS === "web"
              ? undefined
              : `${user?.id ?? "guest"}:${user?.role ?? ""}`
          }
          component={ProfileNavigator}
          options={{ title: t("profile") }}
        />
      </Tabs.Navigator>
    </PersistentTabScenes>
  );
}
function SafetyRoute({
  route,
  navigation,
}: NativeStackScreenProps<RootParamList, "SafetyGroup">) {
  useEffect(() => {
    navigation.replace("Groups");
  }, [navigation]);
  return null;
}
function GroupsRoute({
  route,
}: NativeStackScreenProps<RootParamList, "Groups">) {
  return (
    <GroupsScreen
      eventId={route.params?.eventId}
      newGroup={route.params?.new}
    />
  );
}
function FriendGroupRoute({
  route,
}: NativeStackScreenProps<RootParamList, "FriendGroup">) {
  return <FriendGroupScreen key={route.params.id} id={route.params.id} />;
}
function GroupOutingRoute({
  route,
}: NativeStackScreenProps<RootParamList, "GroupOuting">) {
  return (
    <GroupOutingScreen
      key={route.params.planId}
      groupId={route.params.groupId}
      planId={route.params.planId}
      historyMessageId={route.params.historyMessageId}
    />
  );
}
function GroupInfoRoute({
  route,
}: NativeStackScreenProps<RootParamList, "GroupInfo">) {
  return <GroupInfoScreen groupId={route.params.groupId} />;
}
function GroupOutingsRoute({
  route,
}: NativeStackScreenProps<RootParamList, "GroupOutings">) {
  return (
    <GroupCollectionsScreen groupId={route.params.groupId} kind="outings" />
  );
}
function GroupSharedEventsRoute({
  route,
}: NativeStackScreenProps<RootParamList, "GroupSharedEvents">) {
  return (
    <GroupCollectionsScreen groupId={route.params.groupId} kind="shared" />
  );
}
function GroupEventPickerRoute({
  route,
}: NativeStackScreenProps<RootParamList, "GroupEventPicker">) {
  return <GroupEventPickerScreen {...route.params} />;
}
function GroupNewOutingRoute({
  route,
}: NativeStackScreenProps<RootParamList, "GroupNewOuting">) {
  return <GroupNewOutingScreen routeKey={route.key} {...route.params} />;
}
function OutingsRoute({
  route,
  navigation,
}: NativeStackScreenProps<RootParamList, "Outings">) {
  const ticket = route.params?.ticketId ?? route.params?.ticket;
  const legacy = ticket !== undefined || route.params?.tab === "transfers";
  useEffect(() => {
    if (legacy)
      navigation.replace(
        "TicketTransfers",
        isOutingId(ticket) ? { ticketId: ticket } : undefined,
      );
  }, [legacy, ticket, navigation]);
  return legacy ? null : (
    <OutingsScreen
      key={[
        route.params?.planId,
        route.params?.plan,
        route.params?.event,
        route.params?.new,
      ].join(":")}
      planId={route.params?.planId ?? route.params?.plan}
      eventId={route.params?.event}
      newPlan={route.params?.new}
    />
  );
}
function TicketTransfersRoute({
  route,
}: NativeStackScreenProps<RootParamList, "TicketTransfers">) {
  const ticket = route.params?.ticketId ?? route.params?.ticket;
  return (
    <TicketTransfersScreen
      key={ticket ?? ""}
      ticketId={isOutingId(ticket) ? ticket : undefined}
    />
  );
}
function DashboardRoute() {
  return <DashboardContent />;
}
function ProfileDashboardRoute() {
  return <DashboardContent />;
}
function DashboardContent() {
  const route = useRoute<RouteProp<RootParamList, "Dashboard">>();
  const navigation = useNavigation<NativeStackNavigationProp<RootParamList>>();
  const { user, ready } = useAuth("account");
  const publicDocument =
    route.params?.section === "agreement" ||
    route.params?.section === "stripe-info";
  useFocusEffect(
    useCallback(() => {
      if (ready && !user && !publicDocument)
        navigation.navigate("Auth", {
          returnDashboard: true,
          returnDashboardParams: route.params,
        });
    }, [ready, user, navigation, route.params, publicDocument]),
  );
  const section = [
    "overview",
    "studio",
    "events",
    "new",
    "scanner",
    "wardrobe",
    "finance",
    "invoicing",
    "profile",
    "purchases",
    "promotions",
    "event",
    "edit",
    "company",
    "agreement",
    "stripe-info",
  ].includes(route.params?.section ?? "")
    ? (route.params!.section as DashboardScreenProps["initialSection"])
    : undefined;
  if (!user && !publicDocument)
    return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
  if (route.params?.section === "flow" && user && user.role !== "organizer" && user.role !== "admin")
    return <FlowStaff key={user.id} initialEventId={route.params.eventId}
      exit={() => navigation.popTo("Tabs", { screen: "Home" })} />;
  if (route.params?.section === "flow" && user && (user.role === "organizer" || user.role === "admin"))
    return <StudioFlow key={user.id} initialEventId={route.params.eventId}
      initialFilter={route.params.filter}
      close={() => navigation.popTo("Tabs", { screen: "Home" })}
      admin={user.role === "admin" ? () => navigation.popTo("Admin") : undefined}
    />;
  return (
    <View style={{ flex: 1 }}>
      <DashboardScreen
        onSignIn={() =>
          navigation.navigate("Auth", {
            returnDashboard: true,
            returnDashboardParams: { section: "agreement" },
          })
        }
        key={[
          section,
          route.params?.eventId,
          route.params?.filter,
          route.params?.organizerReturn,
          route.params?.campaignId,
          route.params?.returnStatus,
        ].join(":")}
        initialSection={section}
        onExitEditorLink={section === "edit" || section === "new"
          ? () => navigation.setParams({ section: "events", eventId: undefined, filter: undefined })
          : undefined}
        initialEventId={route.params?.eventId}
        initialEventFilter={route.params?.filter}
        organizerReturn={route.params?.organizerReturn}
        campaignId={route.params?.campaignId}
        returnStatus={route.params?.returnStatus}
        onClose={() => navigation.popTo("Tabs", { screen: "Home" })}
        onScanner={() => navigation.navigate("Scanner")}
        onTickets={() => openAccountPage(navigation, "Tickets")}
        onOrders={() => openAccountPage(navigation, "Orders")}
        onProfileSettings={() =>
          navigation.navigate("Tabs", {
            screen: "Profile",
            params: { screen: "ProfileHome" },
          })
        }
        onPublicProfile={() => {
          if (user) navigation.navigate("PublicProfile", { id: user.id });
        }}
      />
    </View>
  );
}
function ScannerDashboardRoute({
  route,
  navigation,
}: NativeStackScreenProps<RootParamList, "Scanner">) {
  const { user, ready } = useAuth("account");
  useFocusEffect(
    useCallback(() => {
      if (ready && !user) navigation.navigate("Auth", { returnScanner: true });
    }, [ready, user, navigation]),
  );
  return (
    <View style={{ flex: 1 }}>
      <DashboardScreen
        standaloneScanner
        initialSection="scanner"
        initialEventId={route.params?.eventId}
        onClose={() => navigation.popTo("Tabs", { screen: "Home" })}
        onScanner={() => {}}
        onTickets={() => openAccountPage(navigation, "Tickets")}
        onOrders={() => openAccountPage(navigation, "Orders")}
        onProfileSettings={() =>
          navigation.navigate("Tabs", {
            screen: "Profile",
            params: { screen: "ProfileHome" },
          })
        }
        onPublicProfile={() => {
          if (user) navigation.navigate("PublicProfile", { id: user.id });
        }}
      />
    </View>
  );
}
function AdminRoute() {
  return <AdminContent />;
}
function ProfileAdminRoute() {
  return <AdminContent embedded />;
}
function AdminContent({ embedded = false }: { embedded?: boolean }) {
  return (
    <View testID="admin-profile" style={{ flex: 1 }}>
      <View style={{ flex: 1, paddingBottom: 88 }}>
        <AdminScreen />
      </View>
      {!embedded && <SceneMainTabBar />}
    </View>
  );
}
// UIKit cannot push a root card on top of a presented Event modal. Keep the
// purchase stack inside that presentation so an interactive native back swipe
// reveals the actual Event view (including its scroll), not a snapshot or reload.
function EventFlow({ route }: { route: { params: RootParamList["Event"] } }) {
  const nestedEventName: `NestedEvent:${string}` = `NestedEvent:${useId()}`;
  return (
    <ThemeProvider
      value={{
        ...theme,
        colors: { ...theme.colors, background: "transparent" },
      }}
    >
      <Purchase.Navigator
        key={route.params.id}
        initialRouteName="EventDetails"
        screenOptions={{
          headerShown: false,
          animation: "slide_from_right",
          contentStyle: { backgroundColor: colors.bg },
        }}
      >
        <Purchase.Screen
          name="EventDetails"
          component={EventScreen}
          initialParams={route.params}
          options={{
            animation: "none",
            contentStyle: { backgroundColor: "transparent" },
            gestureEnabled: false,
          }}
        />
        {/* Keep nested events inside the current UIKit presentation. A unique route
        name per flow avoids Event > Event without changing native transitions. */}
        <Purchase.Screen
          name={nestedEventName}
          component={EventFlow}
          options={({ route: event }) => ({
            presentation:
              event.params.presentation === "page"
                ? "card"
                : "transparentModal",
            animation:
              event.params.presentation === "page"
                ? "slide_from_right"
                : "none",
            contentStyle: {
              backgroundColor:
                event.params.presentation === "page"
                  ? colors.bg
                  : "transparent",
            },
            gestureEnabled: event.params.presentation === "page",
          })}
        />
        <Purchase.Screen
          name="PublicProfile"
          component={PublicProfileScreen}
          options={{
            presentation: Platform.OS === "web" ? "transparentModal" : "card",
            gestureEnabled: true,
          }}
        />
        <Purchase.Screen
          name="SafetyGroup"
          component={SafetyRoute}
          options={{
            presentation: Platform.OS === "web" ? "transparentModal" : "card",
          }}
        />
        <Purchase.Screen name="Outings" component={OutingsRoute} />
        <Purchase.Screen name="Groups" component={GroupsRoute} />
        <Purchase.Screen name="FriendGroup" component={FriendGroupRoute} />
        <Purchase.Screen name="GroupOuting" component={GroupOutingRoute} />
        <Purchase.Screen name="GroupInfo" component={GroupInfoRoute} />
        <Purchase.Screen name="GroupOutings" component={GroupOutingsRoute} />
        <Purchase.Screen
          name="GroupSharedEvents"
          component={GroupSharedEventsRoute}
        />
        <Purchase.Screen
          name="GroupEventPicker"
          component={GroupEventPickerRoute}
        />
        <Purchase.Screen
          name="GroupNewOuting"
          component={GroupNewOutingRoute}
        />
        <Purchase.Screen
          name="TicketTransfers"
          component={TicketTransfersRoute}
        />
        <Purchase.Screen name="Legal" component={LegalScreen} />
        <Purchase.Screen
          name="Checkout"
          component={CheckoutScreen}
          options={{
            ...nativeBackOptions,
            presentation: Platform.OS === "web" ? "transparentModal" : "card",
          }}
        />
        <Purchase.Screen
          name="CheckoutReturn"
          component={CheckoutReturnScreen}
          options={{
            presentation: "transparentModal",
            animation: "none",
            gestureEnabled: false,
          }}
        />
        <Purchase.Screen
          name="Auth"
          component={AuthScreen}
          options={{
            animation: "fade",
            gestureEnabled: false,
            presentation: Platform.OS === "web" ? "transparentModal" : "card",
          }}
        />
      </Purchase.Navigator>
    </ThemeProvider>
  );
}
// Keep the navigation tree stable when its mirrored state updates the navbar.
const MainNavigationScreens = React.memo(function MainNavigationScreens() {
  return (
    <Root.Navigator
      UNSTABLE_router={
        Platform.OS === "ios" ? profileTabRouter : profileStackRouter
      }
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.bg },
      }}
    >
      <Root.Screen name="Tabs" component={MainTabs} />
      <Root.Screen
        name="Event"
        component={EventFlow}
        options={({ route }) => ({
          presentation:
            route.params.presentation === "page" ? "card" : "transparentModal",
          animation:
            route.params.presentation === "page" ? "slide_from_right" : "none",
          contentStyle: {
            backgroundColor:
              route.params.presentation === "page" ? colors.bg : "transparent",
          },
          gestureEnabled: route.params.presentation === "page",
        })}
      />
      <Root.Screen
        name="Search"
        component={SearchScreen}
        options={{ ...nativeBackOptions, presentation: "card" }}
      />
      <Root.Screen
        name="Notifications"
        component={NotificationsScreen}
        options={{ ...nativeBackOptions, presentation: "card" }}
      />
      <Root.Screen
        name="Auth"
        component={AuthScreen}
        options={{ animation: "fade", gestureEnabled: false }}
      />
      {Platform.OS === "ios" && (
        <>
          <Root.Screen
            name="Tickets"
            component={TicketsScreen}
            options={{ ...nativeBackOptions, presentation: "card" }}
          />
          <Root.Screen
            name="Orders"
            component={OrdersScreen}
            options={{ ...nativeBackOptions, presentation: "card" }}
          />
          <Root.Screen
            name="SavedEvents"
            component={SavedEventsScreen}
            options={{ ...nativeBackOptions, presentation: "card" }}
          />
        </>
      )}
      <Root.Screen
        name="PublicProfile"
        component={PublicProfileScreen}
        options={{ animation: "slide_from_right" }}
      />
      <Root.Screen name="Legal" component={LegalScreen} />
      <Root.Screen name="SafetyGroup" component={SafetyRoute} />
      <Root.Screen name="Outings" component={OutingsRoute} />
      <Root.Screen
        name="Groups"
        component={GroupsRoute}
        options={nativeBackOptions}
      />
      <Root.Screen
        name="FriendGroup"
        component={FriendGroupRoute}
        options={nativeBackOptions}
      />
      <Root.Screen
        name="GroupOuting"
        component={GroupOutingRoute}
        options={nativeBackOptions}
      />
      <Root.Screen
        name="GroupInfo"
        component={GroupInfoRoute}
        options={nativeBackOptions}
      />
      <Root.Screen
        name="GroupOutings"
        component={GroupOutingsRoute}
        options={nativeBackOptions}
      />
      <Root.Screen
        name="GroupSharedEvents"
        component={GroupSharedEventsRoute}
        options={nativeBackOptions}
      />
      <Root.Screen
        name="GroupEventPicker"
        component={GroupEventPickerRoute}
        options={nativeBackOptions}
      />
      <Root.Screen
        name="GroupNewOuting"
        component={GroupNewOutingRoute}
        options={nativeBackOptions}
      />
      <Root.Screen
        name="Checkout"
        component={CheckoutScreen}
        options={{
          ...nativeBackOptions,
          presentation: Platform.OS === "web" ? "transparentModal" : "card",
        }}
      />
      <Root.Screen name="TicketTransfers" component={TicketTransfersRoute} />
      <Root.Screen
        name="Dashboard"
        component={DashboardRoute}
        options={{ animation: "none", gestureEnabled: false }}
      />
      <Root.Screen
        name="Scanner"
        component={ScannerDashboardRoute}
        options={{ animation: "none" }}
      />
      <Root.Screen
        name="ScannerHistory"
        component={ScannerHistoryScreen}
        options={{ ...nativeBackOptions, presentation: "card" }}
      />
      <Root.Screen
        name="Wardrobe"
        component={WardrobeScreen}
        options={{ ...nativeBackOptions, presentation: "card" }}
      />
      <Root.Screen name="QuickScanner" component={QuickScannerScreen} />
      <Root.Screen
        name="Admin"
        component={AdminRoute}
        options={{ animation: "none" }}
      />
      <Root.Screen
        name="CheckoutReturn"
        component={CheckoutReturnScreen}
        options={{
          presentation: "transparentModal",
          animation: "none",
          gestureEnabled: false,
        }}
      />
    </Root.Navigator>
  );
});
function Navigator() {
  const navigator = useNavigationContainerRef<RootParamList>();
  const [dashboardWorkspace, setDashboardWorkspace] = useState(false);
  const [rootState, setRootState] = useState<NavigationState>();
  const syncWorkspace = () => {
    const state = navigator.getRootState();
    setRootState(state);
    diagnosticScreen(navigator.getCurrentRoute()?.name);
    const name = state?.routes[state.index]?.name;
    setDashboardWorkspace(
      name === "Dashboard" || name === "Scanner" || name === "ScannerHistory",
    );
  };

  useEffect(() => {
    if (Platform.OS === "web") return;
    focusManager.setFocused(AppState.currentState === "active");
    const subscription = AppState.addEventListener("change", (state) =>
      focusManager.setFocused(state === "active"),
    );
    return () => {
      subscription.remove();
      focusManager.setFocused(undefined);
    };
  }, []);
  return (
    <View
      style={{
        flex: 1,
        width: "100%",
        alignSelf: "center",
        maxWidth:
          Platform.OS === "web" && !dashboardWorkspace ? 600 : undefined,
      }}
    >
      <NavigationContainer
        ref={navigator}
        onReady={syncWorkspace}
        onStateChange={syncWorkspace}
        theme={theme}
        linking={linking}
      >
        <MainTabBarProvider navigation={navigator} state={rootState}>
          <MainNavigationScreens />
          <PaymentRecovery navigation={navigator} state={rootState} />
          <PushNavigation navigation={navigator} state={rootState} />
          <TicketCacheSync />
        </MainTabBarProvider>
      </NavigationContainer>
    </View>
  );
}
class ErrorBoundary extends React.Component<
  React.PropsWithChildren,
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error) {
    captureAppError(error, true, true);
    console.error("Spottr native screen failed", error);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <View
        style={{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          padding: 30,
          gap: 26,
          backgroundColor: colors.bg,
        }}
      >
        <Logo size={56} />
        <Text style={styles.subtitle}>Something went wrong.</Text>
        <Button
          title="Try again"
          onPress={() => this.setState({ failed: false })}
        />
      </View>
    );
  }
}
export default function App() {
  const [fontsReady] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    Inter_800ExtraBold,
    Inter_900Black,
  });
  return (
    <AppFontsReadyContext.Provider value={fontsReady}>
      <InterfaceProvider>
        <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.bg }}>
          <View
            style={{
              flex: 1,
              width: "100%",
              alignSelf: "center",
            }}
          >
            <SafeAreaProvider>
              <FormKeyboardProvider>
                <ErrorBoundary>
                  <QueryClientProvider client={queryClient}>
                    <AuthProvider>
                      <ToastProvider>
                        <PreferencesProvider>
                          <PushProvider>
                            <StatusBar style="light" />
                            <Navigator />
                          </PushProvider>
                        </PreferencesProvider>
                      </ToastProvider>
                    </AuthProvider>
                  </QueryClientProvider>
                </ErrorBoundary>
              </FormKeyboardProvider>
            </SafeAreaProvider>
          </View>
        </GestureHandlerRootView>
      </InterfaceProvider>
    </AppFontsReadyContext.Provider>
  );
}
