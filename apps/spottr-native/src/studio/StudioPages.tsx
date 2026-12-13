import React, { useLayoutEffect, useRef } from "react";
import { Platform } from "react-native";
import {
  BaseNavigationContainer, CommonActions, NavigationIndependentTree, StackActions, useIsFocused, useTheme,
} from "@react-navigation/native";
import { createNativeStackNavigator, type NativeStackScreenProps } from "@react-navigation/native-stack";
import { flowColors as c } from "./flowTheme";

type Routes = { StudioStart: { value: object }; StudioPage: { value: object } };
const Stack = createNativeStackNavigator<Routes>();

export type PageActions<T> = {
  current: T;
  parent?: T;
  depth: number;
  focused: boolean;
  push(next: T): void;
  back(): void;
  replace(next: T, target?: "current" | "parent" | "root"): void;
};

type Props<T extends object> = {
  initial: T;
  child?: T;
  exit(): void;
  children(page: PageActions<T>): React.ReactElement;
};

// Each level has its own mounted screen. UIKit previews the actual previous view,
// and commits the pop itself on success. A cancellation has no JS side effect.
function Page<T extends object>({ navigation, route, exit, child, children }: Props<T> & NativeStackScreenProps<Routes, keyof Routes>) {
  const focused = useIsFocused();
  const closing = useRef(false);
  const started = useRef(false);
  const state = navigation.getState();
  const index = state.routes.findIndex(row => row.key === route.key);
  const parent = state.routes[index - 1]?.params.value as T | undefined;

  useLayoutEffect(() => {
    const start = navigation.addListener("transitionStart", event => { closing.current = event.data.closing; });
    const cancel = navigation.addListener("gestureCancel", () => { closing.current = false; });
    const focus = navigation.addListener("focus", () => { closing.current = false; });
    return () => { start(); cancel(); focus(); };
  }, [navigation]);
  useLayoutEffect(() => {
    if (!child || started.current || route.name !== "StudioStart") return;
    started.current = true;
    navigation.push("StudioPage", { value: child });
  }, [child, navigation, route.name]);

  // Read the router at dispatch time, not the length captured during render.
  const currentState = () => {
    if (closing.current || !navigation.isFocused()) return;
    const latest = navigation.getState();
    if (latest.routes[latest.index]?.key === route.key) return latest;
  };
  return children({
    current: route.params.value as T, parent, depth: index + 1, focused,
    push(next) {
      if (currentState()) navigation.push("StudioPage", { value: next });
    },
    back() {
      const latest = currentState();
      if (!latest) return;
      if (!latest.index) {
        closing.current = true;
        return exit();
      }
      navigation.dispatch({ ...StackActions.pop(1), source: route.key, target: latest.key });
    },
    replace(next, target = "current") {
      const latest = currentState();
      if (!latest) return;
      if (target === "current") return navigation.setParams({ value: next });
      const end = target === "root" ? 0 : Math.max(0, latest.index - 1);
      const routes = latest.routes.slice(0, end + 1);
      routes[end] = { ...routes[end]!, params: { value: next } };
      navigation.dispatch({ ...CommonActions.reset({ ...latest, index: end, routes }), target: latest.key });
    },
  });
}

export function StudioPages<T extends object>(props: Props<T>) {
  const screens = (
    <Stack.Navigator screenOptions={{
      headerShown: false, contentStyle: { backgroundColor: c.bg }, gestureDirection: "horizontal",
      animation: Platform.OS === "ios" ? "default" : "slide_from_right",
    }}>
      <Stack.Screen name="StudioStart" initialParams={{ value: props.initial }} options={{ gestureEnabled: false }}>
        {screen => <Page {...props} {...screen} />}
      </Stack.Screen>
      <Stack.Screen name="StudioPage">
        {screen => <Page {...props} {...screen} />}
      </Stack.Screen>
    </Stack.Navigator>
  );
  // Expo Web's Studio uses local navigation. Do not serialize internal steps
  // or plan snapshots into the app's public deep links and browser history.
  return Platform.OS === "web" ? <BrowserPages>{screens}</BrowserPages> : screens;
}

function BrowserPages({ children }: { children: React.ReactElement }) {
  const theme = useTheme();
  return <NavigationIndependentTree>
    <BaseNavigationContainer theme={theme}>{children}</BaseNavigationContainer>
  </NavigationIndependentTree>;
}
