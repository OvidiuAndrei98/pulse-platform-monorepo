import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import test from "node:test";
import React from "react";
import ts from "typescript";
import { studioSection } from "../src/studio/studioEntry";
import { nativePath } from "../src/navigation/links";

const native = createRequire(require.resolve("@react-navigation/native/package.json"));
const core = createRequire(native.resolve("@react-navigation/core/package.json"));
const { StackRouter, StackActions, CommonActions } = core("@react-navigation/routers");

// Execute the actual screen render callbacks with React Navigation's stack router.
// We deliver events at the JS boundary. UIKit and its animation are device checks.
function loadStack(file: string, platform = "ios") {
  const source = readFileSync(resolve(__dirname, "../src/studio/" + file + ".tsx"), "utf8");
  const exports: any = {};
  const deps: Record<string, unknown> = {
    react: { ...React, useCallback: (fn: unknown) => fn, useState: (value: unknown) => [value], useRef: (current: unknown) => ({ current }), useLayoutEffect: (fn: () => void) => fn() },
    "react-native": { Platform: { OS: platform, isPad: false }, StyleSheet: { create: (styles: unknown) => styles } },
    "../ui/pageLayout": { pageLayout: { headerHeight: 44 } },
    "@react-navigation/native": { ...core("@react-navigation/core"), useIsFocused: () => true },
    "@react-navigation/native-stack": { createNativeStackNavigator: () => ({ Navigator: "Navigator", Screen: "Screen" }) },
    "../ui/useReducedMotionPreference": { useReducedMotionPreference: () => false },
    "../dashboard/StudioBack": { StudioNativeRoute: React.createContext(false) },
    "./flowTheme": { useFlowLayout: () => ({ top: 60, pad: 20, wide: false }), flowColors: { bg: "#070709" } },
  };
  runInNewContext(ts.transpileModule(source, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true,
  } }).outputText, { exports, require: (id: string) => deps[id] });
  return exports;
}

function stack(platform = "ios") {
  const exports = loadStack("StudioStack", platform);
  const navigator = exports.StudioStack({ render: (scene: unknown) => scene }).props.children;
  const [tabs, detail] = navigator.props.children;
  const options = { routeNames: [tabs.props.name, detail.props.name], routeParamList: {}, routeGetIdList: {} };
  const router = StackRouter({ initialRouteName: tabs.props.name });
  let state = router.getInitialState(options);
  const dispatch = (action: unknown) => { state = router.getStateForAction(state, action, options) ?? state; };
  function current() {
    const route = state.routes[state.index];
    const navigation = {
      getState: () => state,
      pop: (count: number) => dispatch(StackActions.pop(count)),
      push: (page: string, params: object) => dispatch(StackActions.push(page, params)),
      goBack: () => dispatch(CommonActions.goBack()),
      popToTop: () => dispatch(StackActions.popToTop()),
      isFocused: () => route.key === state.routes[state.index].key,
    };
    if (state.index) return detail.props.children({ navigation, route });
    const element = tabs.props.children({ navigation });
    return element.type(element.props);
  }
  return { current, get routes() { return state.routes; }, options: navigator.props.screenOptions, tabs: tabs.props.options,
    outerGesture: (state: object) => detail.props.options({ route: { state, params: { page: "event" } } }).gestureEnabled };
}

function section(initial: object, child?: object, platform = "ios") {
  let exits = 0;
  const screens = loadStack("StudioPages", platform).StudioPages({
    initial, child, exit: () => { exits++; }, children: (actions: unknown) => actions,
  });
  const [start, page] = screens.props.children;
  const options = { routeNames: [start.props.name, page.props.name], routeGetIdList: {},
    routeParamList: { [start.props.name]: start.props.initialParams } };
  const router = StackRouter({ initialRouteName: start.props.name });
  let state = router.getInitialState(options);
  const dispatch = (action: unknown) => { state = router.getStateForAction(state, action, options) ?? state; };
  function current() {
    const route = state.routes[state.index];
    const listeners = new Map<string, (event: unknown) => void>();
    const navigation = {
      getState: () => state,
      addListener: (name: string, handler: (event: unknown) => void) => {
        listeners.set(name, handler);
        return () => listeners.delete(name);
      },
      isFocused: () => state.routes[state.index].key === route.key,
      dispatch,
      push: (page: string, params: object) => dispatch(StackActions.push(page, params)),
      setParams: (params: object) => dispatch(CommonActions.setParams(params)),
    };
    const view = (state.index ? page : start).props.children({ navigation, route });
    const actions = view.type(view.props);
    return {
      ...actions, key: route.key,
      start: () => listeners.get("transitionStart")!({ data: { closing: true } }),
      cancel: () => listeners.get("gestureCancel")!({}),
      finish: () => dispatch({ ...StackActions.pop(1), source: route.key, target: state.key }),
    };
  }
  return {
    current, systemBack: () => dispatch(CommonActions.goBack()), get state() { return state; }, get exits() { return exits; },
    restoreEmptyHistory() { state = router.getRehydratedState({ routes: [] }, options); },
  };
}

test("only consecutive iPhone headers share Back and the visible screen owns the action", () => {
  const { SettingsBackHost, sharedBack } = loadStack("SettingsBack");
  const child = React.createElement("test");
  assert.notEqual(SettingsBackHost({ children: child }), child);
  const documents = section({});
  const list = documents.current();
  const first = { focused: true, back: list.back };
  assert.equal(sharedBack([first]), undefined);
  list.push({ documentId: "invoice-42" });
  const doc = documents.current();
  const previous = { focused: false, back: list.back };
  const top = { focused: true, back: doc.back };
  assert.equal(sharedBack([previous, { ...top, focused: false }]), undefined);
  doc.start();
  doc.cancel();
  const back = sharedBack([previous, top]);
  assert.equal(back, doc.back);
  back();
  back();
  assert.equal(documents.current().key, list.key);
  assert.equal(documents.exits, 0);
  assert.equal(sharedBack([first]), undefined);
});

test("Android keeps its own header and system Back consumes only the visible page", () => {
  const child = React.createElement("test");
  assert.equal(loadStack("SettingsBack", "android").SettingsBackHost({ children: child }), child);
  const nav = stack("android");
  assert.equal(nav.options.animation, "slide_from_right");
  nav.current().push({ page: "finance" });
  const finance = nav.routes.at(-1).key;
  nav.current().push({ page: "documents", collection: "commission" });
  const docs = section({}, undefined, "android");
  const list = docs.current();
  list.push({ documentId: "invoice-42" });
  docs.systemBack();
  assert.equal(docs.current().key, list.key);
  assert.equal(docs.exits, 0);
  nav.current().pop();
  assert.equal(nav.routes.at(-1).key, finance);
});

test("finance pages pop to the original finance route and keep document collections distinct", () => {
  const nav = stack();
  nav.current().push({ page: "finance" });
  const finance = nav.routes.at(-1).key;
  for (const section of ["refunds", "revenue"]) {
    nav.current().push({ page: "finance", section });
    const child = nav.routes.at(-1);
    assert.equal(child.params.section, section);
    assert.notEqual(child.key, finance);
    nav.current().push({ page: "finance", section });
    assert.equal(nav.routes.length, 3);
    nav.current().pop();
    assert.equal(nav.routes.at(-1).key, finance);
  }
  nav.current().push({ page: "documents" });
  const all = nav.routes.at(-1).key;
  for (const collection of ["commission", "buyer", "promotion"]) {
    nav.current().push({ page: "documents", collection });
    assert.equal(nav.routes.at(-1).params.collection, collection);
    nav.current().pop();
    assert.equal(nav.routes.at(-1).key, all);
  }
  nav.current().pop();
  assert.equal(nav.routes.at(-1).key, finance);
});

test("canceling a document swipe keeps its detail, completing it restores the same list", () => {
  const nav = section({});
  const list = nav.current();
  list.push({ documentId: "invoice-42" });
  const invoice = nav.current();
  invoice.start();
  invoice.cancel();
  assert.equal(nav.current().key, invoice.key);
  invoice.start();
  invoice.finish();
  assert.equal(nav.current().key, list.key);
  assert.equal(nav.exits, 0);
});

test("returning from a tool reuses the event summary with or without the default section", () => {
  for (const section of [undefined, "summary"]) {
    const nav = stack();
    nav.current().push({ page: "event", id: "a", section });
    const summary = nav.routes[1].key;
    nav.current().push({ page: "offline", id: "a" });
    nav.current().pop();
    assert.equal(nav.routes.at(-1).key, summary);
    nav.current().push({ page: "team", id: "a" });
    nav.current().push({ page: "event", id: "a", section: section ? undefined : "summary" });
    assert.equal(nav.routes.at(-1).key, summary);
    nav.current().push({ page: "event", id: "a", section: "tickets" });
    assert.notEqual(nav.routes.at(-1).key, summary);
  }
});

test("empty navigation history restores the correct start page for each Studio entry", () => {
  for (const initial of [{ page: "overview" }, { page: "placement", id: "event" }, { page: "receipt", campaign: "return" }]) {
    const nav = section(initial);
    nav.restoreEmptyHistory();
    assert.equal(nav.current().depth, 1);
    assert.deepEqual(nav.current().current, initial);
    nav.current().back();
    assert.equal(nav.exits, 1);
  }
});

test("a shortcut to a child still places its real parent underneath it", () => {
  for (const [from, to] of [["social", "method"], ["menu", "details"], ["menu", "tickets"]]) {
    const nav = section({ page: from }, { page: to });
    const parent = nav.current();
    const child = nav.current();
    assert.equal(child.parent.page, from);
    assert.equal(child.current.page, to);
    child.start();
    child.finish();
    assert.equal(nav.state.routes[0].key, parent.key);
    assert.equal(nav.state.index, 0);
    assert.equal(nav.exits, 0);
  }
});

test("two Back requests on a campaign cannot empty the history or exit the root twice", () => {
  const nav = section({ page: "overview" });
  const root = nav.current();
  root.push({ page: "receipt" });
  const detail = nav.current();
  detail.back();
  detail.back();
  assert.equal(nav.state.routes.length, 1);
  assert.equal(nav.current().key, root.key);
  assert.equal(nav.exits, 0);
  const exit = nav.current().back;
  exit();
  exit();
  assert.equal(nav.exits, 1);
  assert.equal(nav.current().current.page, "overview");
});

test("interactive Back reveals the correct mounted parent, cancellation keeps details and tap plus swipe consumes one level", () => {
  const outer = stack();
  for (const [from, to] of [["insights","receipt"], ["social","method"], ["menu","date"], ["placement","period"]]) {
    const nav = section({ page: from });
    const parent = nav.current();
    assert.equal(outer.outerGesture(nav.state), true);
    parent.push({ page: to });
    const detail = nav.current();
    detail.start();
    assert.equal(outer.outerGesture(nav.state), false);
    assert.equal(nav.state.routes.at(-2).key, parent.key);
    assert.equal(detail.parent.page, from);
    detail.back();
    detail.cancel();
    assert.equal(nav.current().key, detail.key);
    assert.equal(nav.state.routes.length, 2);
    detail.start();
    detail.back();
    assert.equal(nav.current().key, detail.key);
    detail.finish();
    detail.back();
    assert.equal(nav.current().key, parent.key);
    assert.equal(outer.outerGesture(nav.state), true);
    assert.equal(nav.exits, 0);
  }
});

test("after a cancelled swipe the same mounted campaign still accepts a Back tap", () => {
  const nav = section({ page: "insights" });
  nav.current().push({ page: "receipt" });
  const receipt = nav.current();
  receipt.start();
  receipt.cancel();
  receipt.back();
  assert.equal(nav.current().current.page, "insights");
  assert.equal(nav.exits, 0);
});

test("rapid swipes and a delayed native dismissal target only their originating route", () => {
  const nav = section({ page: "overview" });
  nav.current().push({ page: "insights" });
  const filtered = nav.current();
  filtered.push({ page: "receipt" });
  const receipt = nav.current();
  receipt.back();
  receipt.finish();
  assert.equal(nav.current().key, filtered.key);
  nav.current().push({ page: "receipt" });
  receipt.finish();
  assert.equal(nav.current().depth, 3);
  for (const page of ["receipt", "insights"]) {
    const step = nav.current();
    assert.equal(step.current.page, page);
    step.start();
    step.finish();
    step.finish();
  }
  assert.equal(nav.current().current.page, "overview");
  assert.equal(nav.exits, 0);
});

test("changing a preselected event replaces its placement and preserves a valid section root", () => {
  const nav = section({ page: "placement", id: "original" });
  nav.current().push({ page: "picker" });
  nav.current().replace({ page: "placement", id: "selected" }, "parent");
  assert.equal(nav.current().current.id, "selected");
  assert.equal(nav.current().depth, 1);
  nav.current().back();
  assert.equal(nav.exits, 1);
});

test("Studio uses the system iOS transition with no swipe out from its tab root", () => {
  const nav = stack();
  assert.equal(nav.options.animation, "default");
  assert.equal(nav.options.gestureEnabled, true);
  assert.equal(nav.options.fullScreenGestureEnabled, undefined);
  assert.equal(nav.tabs.gestureEnabled, false);
  assert.equal(nav.routes.length, 1);
});

test("repeated taps and report shortcuts reuse only the matching edition and mode", () => {
  const nav = stack();
  const event = { page: "event", id: "A" };
  nav.current().push(event);
  const key = nav.routes.at(-1).key;
  const entry = nav.current();
  entry.push(event);
  entry.push({ page: "manage", id: "A" });
  entry.push({ page: "manage", id: "A" });
  nav.current().push({ page: "scans", id: "A" });
  assert.equal(nav.routes.length, 4);
  nav.current().push(event);
  assert.equal(nav.routes.length, 2);
  assert.equal(nav.routes.at(-1).key, key);
  nav.current().push({ page: "event", id: "B" });
  nav.current().push({ page: "edit", id: "B", initialStep: "lineup" });
  nav.current().push({ page: "edit", id: "B", initialStep: "tickets" });
  assert.equal(nav.routes.length, 5);
  nav.current().pop();
  assert.equal(nav.current().detail.initialStep, "lineup");
});

test("back returns exactly one level to the mounted caller with its edition", () => {
  for (const trail of [["event", "manage", "edit"], ["event", "scanner", "offline"],
    ["wardrobe", "team"], ["finance", "stripe", "company"], ["finance", "invoicing", "documents"]]) {
    const nav = stack();
    const root = nav.current();
    for (const page of trail) nav.current().push({ page, id: "venue" });
    const keys = nav.routes.map((route: { key: string }) => route.key);
    root.push({ page: "purchases" });
    assert.equal(nav.routes.length, trail.length + 1, "an unfocused parent cannot push twice");
    for (const page of [...trail].reverse()) {
      assert.equal(nav.current().detail.page, page);
      assert.equal(nav.current().detail.id, "venue");
      assert.equal(nav.routes.at(-1).key, keys.pop());
      nav.current().pop();
    }
    assert.equal(nav.routes.length, 1);
    assert.equal(nav.routes[0].key, keys[0]);
    root.push({ page: "event" });
    nav.current().push({ page: "team" });
    nav.current().root();
    assert.equal(nav.routes.length, 1);
  }
});

test("Studio is the default for login, Admin, legacy URLs, and new module links", () => {
  for (const name of [undefined, "flow", "overview", "unknown"]) assert.equal(studioSection(name), "overview");
  assert.equal(studioSection("account"), "studio");
  assert.equal(studioSection("overview", "connect"), "stripe");
  assert.equal(studioSection("overview", "promotion"), "promotions");
  assert.equal(nativePath("/studio/scan?eventId=e"), "studio/scanner?eventId=e");
  assert.equal(nativePath("/studio/desk?eventId=e"), "studio/wardrobe?eventId=e");
  assert.equal(nativePath("/studio/editor?eventId=e"), "studio/edit?eventId=e");
  assert.equal(nativePath("/studio/editor"), "studio/new");
  assert.equal(nativePath("/studio/editor?template=e&from=event"), "studio/template?from=event&eventId=e");
  assert.equal(nativePath("/studio/scan?eventId=e&action=offline"), "studio/offline?eventId=e");
  assert.equal(nativePath("/studio/scan?eventId=e&action=team"), "studio/team?eventId=e");
  for (const view of ["scans", "social", "method"]) {
    assert.equal(nativePath("/studio/report?eventId=e&view=" + view), "studio/" + view + "?eventId=e");
    assert.equal(studioSection(view), view);
  }
});
