import React, { useLayoutEffect, useRef, useState } from "react";
import type { StudioMobileTab } from "./FlowDock";
import { useStudioDesktop } from "./useStudioDesktop";
import { Platform } from "react-native";
import { getFocusedRouteNameFromRoute } from "@react-navigation/native";
import { type NativeStackNavigationProp, createNativeStackNavigator } from "@react-navigation/native-stack";
import { StudioNativeRoute } from "../dashboard/StudioBack";
import { useReducedMotionPreference } from "../ui/useReducedMotionPreference";
import { flowColors as c } from "./flowTheme";
import type { StudioSection } from "./studioEntry";

type Destination = Exclude<StudioSection, "overview" | "events" | "studio" | "profile" | "template" | "method">;

export type Detail = {
  page: Destination;
  section?: string;
  receipt?: string;
  fromFeatured?: boolean;
  template?: boolean;
  method?: boolean;
  initialStep?: "details" | "date" | "tickets" | "lineup";
  id?: string;
  collection?: "buyer" | "commission" | "promotion";
  parent?: Detail;
};

type Routes = { StudioTabs: undefined; StudioDetail: Detail };
const Stack = createNativeStackNavigator<Routes>();
type Navigation = NativeStackNavigationProp<Routes>;

export type StudioScene = {
  detail?: Detail;
  hidden?: boolean;
  selectTab?(tab: StudioMobileTab): void;
  replace?(detail: Detail, remember?: boolean): void;
  push(next: Detail): void;
  section(next: Detail): void;
  pop(): void;
  root(): void;
};

type Props = {
  tab?: StudioMobileTab;
  selectTab?(tab: StudioMobileTab): void;
  initial?: Detail;
  render(scene: StudioScene): React.ReactElement;
};

function sameDestination(a: Detail, b: Detail) {
  if (a.page !== b.page || a.id !== b.id) return false;
  // Direct links can spell out the default event section. A shortcut back
  // to it must reveal the same mounted summary, including its checklist.
  if (a.page === "event" && (a.section ?? "summary") !== (b.section ?? "summary")) return false;
  if ((a.page === "finance" || a.page === "wardrobe" || a.page === "team" || a.page === "manage") && a.section !== b.section) return false;
  return a.collection === b.collection && a.receipt === b.receipt &&
    a.initialStep === b.initialStep && !!a.template === !!b.template && !!a.method === !!b.method;
}

function nativeScene(navigation: Navigation, detail?: Detail): StudioScene {
  return {
    detail,
    section(next) {
      if (!navigation.isFocused()) return;
      const tabs = navigation.getState().routes[0];
      if (tabs) navigation.reset({ index: 1, routes: [{ name: "StudioTabs", key: tabs.key }, { name: "StudioDetail", params: next }] });
    },
    push(next) {
      if (!navigation.isFocused()) return;
      // Reuse a mounted destination only within this Studio stack, for this
      // edition and entry mode. Identical posters and titles are unrelated.
      const { routes, index } = navigation.getState();
      for (let i = index; i > 0; i--) {
        const previous = routes[i]?.params;
        if (previous && sameDestination(previous, next)) {
          if (i !== index) navigation.pop(index - i);
          return;
        }
      }
      // The stack owns history. A child only needs its immediate caller's page.
      navigation.push("StudioDetail", { ...next, parent: detail && { page: detail.page, id: detail.id } });
    },
    pop() {
      if (navigation.isFocused()) navigation.goBack();
    },
    root() {
      if (navigation.isFocused()) navigation.popToTop();
    },
  };
}

function Tabs({ initial, render, navigation }: Props & { navigation: Navigation }) {
  const opened = useRef(false);
  useLayoutEffect(() => {
    if (!initial || opened.current) return;
    opened.current = true;
    navigation.push("StudioDetail", initial);
  }, [navigation, initial]);
  return render(nativeScene(navigation));
}

type WorkspaceLocation = { tab: StudioMobileTab; detail?: Detail };

function workspacePath({tab, detail}: WorkspaceLocation) {
  const page = detail?.template ? "template" : detail?.method ? "method" :
    detail?.page === "manage" ? "event" : detail?.page ??
      (tab === "home" ? "" : tab === "studio" ? "account" : tab === "scan" ? "scanner" : "events");
  const url = new URL("/studio" + (page ? "/" + page : ""), window.location.origin);
  if (detail?.id) url.searchParams.set("eventId", detail.id);
  if (detail?.receipt && page === "promotions") url.searchParams.set("receipt", detail.receipt);
  if (detail?.section) url.searchParams.set(page === "finance" ? "view" : "section", detail.section);
  if (detail?.collection) url.searchParams.set("collection", detail.collection);
  if (detail?.initialStep) url.searchParams.set("step", detail.initialStep);
  return url.pathname + url.search;
}

// React Navigation registers its window listener when the shell mounts. Route
// same-workspace Back/Forward first, before it can remount the whole catalog.
// Only a currently mounted Studio workspace can claim its own entries.
const workspaces = new Map<string, (item: WorkspaceLocation) => void>();

export function useStudioBrowserHistory() {
  useLayoutEffect(() => {
    if (Platform.OS !== "web") return;
    function restore(event: PopStateEvent) {
      const item = event.state?.studio;
      const visit = item && workspaces.get(item.token);
      if (!visit) return;
      event.stopImmediatePropagation();
      visit(item);
    }
    window.addEventListener("popstate", restore, true);
    return () => window.removeEventListener("popstate", restore, true);
  }, []);
}

function BrowserStack({ initial, render, tab = "home", selectTab }: Props) {
  const desktop = useStudioDesktop() && !!selectTab;
  const routed = !!selectTab;
  const scope = useRef<string>("");
  const current = useRef<WorkspaceLocation>({ tab, detail: initial });
  const [detail, set] = useState(initial);
  useLayoutEffect(() => {
    if (!routed) return;
    const token = scope.current ||= Math.random().toString(36).slice(2);
    current.current = { tab, detail };
    const studio = { ...current.current, token };
    history.replaceState({ ...history.state, studio }, "");
    workspaces.set(token, item => {
      current.current = item;
      set(item.detail);
      selectTab?.(item.tab);
    });
    return () => { workspaces.delete(token); };
  }, [routed, selectTab]);
  function visit(next: Detail | undefined, target = tab, replace = false) {
    const destination = { tab: target, detail: next };
    const path = workspacePath(destination);
    if (!replace && workspacePath(current.current) === path) return;
    const studio = { token: scope.current, ...destination, previous: !replace || history.state?.studio?.previous };
    history[replace ? "replaceState" : "pushState"]({ ...history.state, studio }, "", path);
    current.current = destination;
    set(next);
    selectTab?.(target);
  }
  const trail: (Detail | undefined)[] = [];
  for (let page = detail; page; page = page.parent) trail.unshift(page);
  trail.unshift(undefined);
  // Keep the browser's scroll nodes and local form state until their route
  // is popped. Activity suspends effects (including polling) underneath.
  return <>{trail.map((page, depth) => (
    <React.Activity key={depth + ":" + (page?.page ?? "tabs")} mode={page === detail ? "visible" : "hidden"}>
      {render({
        detail: page,
        hidden: page !== detail,
        selectTab: routed ? target => visit(undefined, target) : undefined,
        replace: routed && (desktop || page?.page==="event") ? (target, remember) => visit(target, tab, !remember) : undefined,
        section: desktop ? next => visit(next) : next => set(current => current === page ? next : current),
        push: routed ? next => {
          if (detail !== page) return;
          if (page && sameDestination(page, next)) return;
          visit({ ...next, parent: page });
        } : next => set(current => {
          if (current !== page) return current;
          for (let cursor = current; cursor; cursor = cursor.parent) {
            if (sameDestination(cursor, next)) return cursor;
          }
          return { ...next, parent: current };
        }),
        pop: routed ? () => {
          if (history.state?.studio?.previous) history.back();
          else visit(page?.parent, tab, true);
        } : () => set(current => current === page ? current?.parent : current),
        root: routed ? () => visit(undefined) : () => set(current => current === page ? undefined : current),
      })}
    </React.Activity>
  ))}</>;
}

export function StudioStack(props: Props) {
  const reduced = useReducedMotionPreference();
  if (Platform.OS === "web") return <BrowserStack {...props} />;
  return (
    <StudioNativeRoute.Provider value>
      <Stack.Navigator screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: c.bg },
        animation: reduced ? "none" : Platform.OS === "ios" ? "default" : "slide_from_right",
        gestureDirection: "horizontal",
        gestureEnabled: true,
      }}>
        <Stack.Screen name="StudioTabs" options={{ gestureEnabled: false }}>
          {({ navigation }) => <Tabs {...props} navigation={navigation} />}
        </Stack.Screen>
        <Stack.Screen name="StudioDetail" options={({ route }) => ({
          ...(route.params.fromFeatured && !reduced ? { animation: "fade" as const, animationDuration: 180 } : {}),
          // A child page owns the interactive pop. Only the section root can reveal its caller.
          gestureEnabled: getFocusedRouteNameFromRoute(route) !== "StudioPage",
        })}>
          {({ route, navigation }) => props.render(nativeScene(navigation, route.params))}
        </Stack.Screen>
      </Stack.Navigator>
    </StudioNativeRoute.Provider>
  );
}
