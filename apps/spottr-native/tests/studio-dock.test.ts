import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import React from "react";
import { studioMobileTabs, type StudioFlowTab } from "@packages/app-core/studio/flow";
import * as mainTabs from "@packages/app-core/navigation/mainTabs";
import * as tabQueue from "../src/navigation/tabSelectionQueue";

const { hooks, modules } = require("../../pulse-app/scripts/helpers/qaHarness.cjs");

function mount() {
  const host = hooks();
  const selections: string[] = [];
  const springs: number[] = [];
  const react = { ...React, ...host.react, useLayoutEffect: host.react.useEffect };
  const { FlowDock } = modules({
    react: { ...react, default: react },
    "react-native": { Platform: { OS: "ios" }, StyleSheet: { create: Object } },
    "react-native-reanimated": {
      useSharedValue: (value: unknown) => react.useMemo(() => ({ value }), []),
      runOnUI: (fn: Function) => fn, cancelAnimation() {},
    },
    "react-native-safe-area-context": { useSafeAreaInsets: () => ({ bottom: 34 }) },
    "@react-navigation/native": {},
    "@packages/app-core/navigation/mainTabs": mainTabs,
    "@packages/app-core/studio/flow": { studioMobileTabs },
    "./tabSelectionQueue": tabQueue,
    "./tabCapsuleSpring": { withTabTravel: (target: number) => { springs.push(target); return target; } },
    "./profileStackRouter": {}, "./useNavbarScroll": {},
    "../ui/useReducedMotionPreference": { useReducedMotionPreference: () => false },
    "../auth/AuthProvider": { useAuth: () => ({ user: { id: "organizer" } }) },
    "../navigation/TabBar": { TabBar: "TabBar" }, "./TabBar": {},
    "../usePreferences": { usePreferences: () => ({ copy: String, language: "en" }) },
    "lucide-react-native": {}, "../ui/Text": {},
  }).load(path.resolve(__dirname, "../src/studio/FlowDock.tsx"));
  const render = (tab: StudioFlowTab, enabled = true) => host.render(() =>
    FlowDock.type({ tab, enabled, select: (value: string) => selections.push(value) }).props);
  return { render, selections, springs, unmount: host.unmount };
}

test("Studio acknowledges the last iOS touch without restarting the capsule when the page arrives", async () => {
  const dock = mount();
  const initial = dock.render("home");
  assert.deepEqual(initial.state.routes.map((route:{name:string})=>route.name), ["home","events","scan","studio"]);
  assert.ok(initial.indicatorMotion?.gestureCommand, "The Studio dock must track UI-thread trips");
  initial.indicatorMotion.measure(100);
  const { indicatorMotion: motion, onSelectTab } = dock.render("home");
  const command = motion.gestureCommand;
  for (const [id, index] of [[1, 1], [2, 3]] as const) {
    command.value = { ...command.value, id, index, pending: true };
    onSelectTab(studioMobileTabs[index], id);
  }
  await Promise.resolve();
  assert.deepEqual(dock.selections, ["studio"]);
  motion.position.value = 137;
  const arrived = dock.render("studio");
  assert.equal(arrived.indicatorMotion.position.value, 137);
  assert.equal(command.value.acknowledgedId, 2);
  assert.deepEqual(dock.springs, []);
  dock.render("events");
  assert.deepEqual(dock.springs, [100], "Non-gesture navigation still moves the capsule");
  dock.unmount();
});

test("Studio ignores covered tabs and cancels outstanding selections on exit", async () => {
  const dock = mount();
  const covered = dock.render("home", false);
  assert.equal(covered.onSelectTab("events"), false);
  const bar = dock.render("home");
  assert.equal(bar.onSelectTab("studio"), true);
  bar.onSelectTab("events", 1);
  dock.unmount();
  await Promise.resolve();
  assert.deepEqual(dock.selections, ["studio"]);
});

test("iPhone keeps hidden Studio layouts intact but only the focused, visible page is interactive", () => {
  const fill = { position: "absolute", top: 0, bottom: 0, left: 0, right: 0 };
  const { StudioTabPane } = modules({
    react: React,
    "react-native": { Platform: { OS: "ios" }, StyleSheet: { create: Object, absoluteFill: fill } },
    "../navigation/useNavbarScroll": {},
  }).load(path.resolve(__dirname, "../src/studio/StudioTabPane.tsx"));
  for (const visible of [false, true]) for (const active of [false, true]) {
    const pane = StudioTabPane({ visible, active, children: "page" });
    const page = pane.props.children.props;
    const enabled = visible && active;
    assert.equal(pane.props.value, enabled);
    assert.deepEqual(Object.assign({}, ...page.style), visible ? fill : { ...fill, opacity: 0 });
    assert.equal(page.pointerEvents, enabled ? "auto" : "none");
    assert.equal(page["aria-hidden"], !enabled);
    assert.equal(page.children, "page");
  }
});
