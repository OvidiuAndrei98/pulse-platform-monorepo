import assert from 'node:assert/strict';
import {checkoutTotals} from '@packages/app-core/checkout/totals';
import * as financialStudio from '@packages/app-core/dashboard/financialStudio';
import * as polling from '@packages/app-core/dashboard/polling';
import { createPromotionCheckoutGuard } from '@packages/app-core/promotions/checkout';
import * as studioPromotions from '@packages/app-core/studio/promotions';
import { promotionDates } from '@packages/app-core/promotions/promotionDates';
import * as eventConstants from '@packages/app-core/events/constants';
import { eventDirections } from '@packages/app-core/events/directions';
import * as dashboardEvents from '@packages/app-core/events/dashboardEvents';
import * as documentFilters from '@packages/app-core/studio/documents';
import * as studioPayments from '@packages/app-core/studio/payments';
import * as editorSections from '@packages/app-core/events/editorSections';
import * as studioFinance from '@packages/app-core/studio/finance';
import * as studioFilters from '@packages/app-core/studio/filters';
import * as studioEditor from '../src/studio/editorDraft';
import { emptyEvent } from '../src/dashboard/data';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import test, { before } from 'node:test';
import ts from 'typescript';
import React from 'react';
import { colors as themeColors } from '../src/ui/theme';
import { drawerDesign, drawerShadeColors } from '@packages/app-core/presentation/drawerDesign';
import { loadYoga } from 'yoga-layout/load';
let Yoga: Awaited<ReturnType<typeof loadYoga>>;
before(async () => { Yoga = await loadYoga(); });

// Execute the actual JSX with deterministic hook/data fixtures. Layout is Yoga,
// as on iOS/Android: a browser CSS measurement cannot catch percentage-height bugs.
const flatten = (style: any): any => Array.isArray(style) ? Object.assign({}, ...style.map(flatten)) : style || {};
function loadUI(relative: string, overrides: Record<string, any> = {}, platform = 'ios'): any {
  const cache = new Map();
  const colors = { text: '#fff', muted: '#aaa', accent: '#ff0044' };
  const fakeReact = { ...React, useEffect() {}, useLayoutEffect() {}, useCallback: (f: any) => f, useMemo: (f: any) => f(), useRef: (value: any) => ({ current: value }), useState: (initial: any) => [typeof initial === 'function' ? initial() : initial, () => {}] };
  const rn = { View: 'View', Pressable: 'Pressable', ScrollView: 'ScrollView', Modal: 'Modal', Platform: { OS: platform }, useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1 }), StyleSheet: { create: (s: any) => s, flatten } };
  const deps: Record<string, any> = {
    react: { __esModule: true, default: fakeReact, ...fakeReact },
    'react-native': rn,
    './theme': { colors: themeColors },
    '../ui/theme': { colors: themeColors },
    'lucide-react-native': new Proxy({}, { get: (_, key) => String(key) }),
    '../usePreferences': { usePreferences: () => ({ copy: (key: string) => key, language: 'en' }) },
    '../auth/AuthProvider': { accountApi() { throw new Error('No network in layout tests'); }, useAuth: () => ({ user: { id: 'organizer', username: 'QA', email: 'qa@example.test' }, controller: {} }) },
    '../ui/Text': { Text: 'Text' },
    '../ui/common': { useOpenLink: () => ({}), Loading: 'Loading', Feedback: 'Feedback' },
    './common': { dColors: colors, useAction: () => ({}), useDashboardQuery: (path: string) => ({ data: path.endsWith('/plans') ? [{ id: 'one_day', placement: 'home_banner', amountRon: 50 }] : [] }), Action: 'Action', Field: 'Field', Select: 'Select', Confirm: 'Confirm' },
    './managementData': { invoiceStats: () => ({ issued: 0, inProgress: 0, attention: 0 }), financeSummary: () => ({ customerTotal: 0, platformFee: 0, tickets: 0 }) },
    './useOrganizerFlow': { useOrganizerFlow: () => ({}) },
    './useDashboardPolling': { useDashboardPolling() {} },
    './StudioBack': { useStudioBackStep() {} },
    '@packages/app-core/dashboard/polling': polling,
    '@packages/app-core/dashboard/financialStudio': financialStudio,
    '@packages/app-core/promotions/checkout': { createPromotionCheckoutGuard },
    '@packages/app-core/studio/promotions': studioPromotions,
    '../data/useEventClock': { useEventClock: Date.now },
    './usePromotionBilling': { usePromotionBilling: () => ({ details: {}, saved: { address: 'Test street', city: 'Test city' }, source: 'saved' }) },
    '@packages/app-core/promotions/promotionBilling': { isPromotionBucharestAddress: () => false },
    ...overrides,
  };
  function load(file: string): any {
    if (cache.has(file)) return cache.get(file);
    const exports = {};
    cache.set(file, exports);
    const output = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, esModuleInterop: true, target: ts.ScriptTarget.ES2022 } }).outputText;
    runInNewContext(output, { exports, __DEV__: false, require: (name: string) => {
      if (deps[name]) return deps[name];
      if (name === '../profile/settingsStyles' || name === './settingsStyles') return load(resolve(file, '..', name + '.ts'));
      if (name === './managementUi' || name === './FinancialUi') return load(resolve(file, '..', name + '.tsx'));
      return {};
    }, console });
    return exports;
  }
  return load(resolve(__dirname, '../src', relative));
}
function elements(node: any): any[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  return [node, ...elements((node.props as any).children)];
}
function apply(node: any, style: any) {
  const s = flatten(style);
  if (s.height !== undefined) node.setHeight(s.height);
  if (s.minHeight !== undefined) node.setMinHeight(s.minHeight);
  if (s.flexGrow !== undefined) node.setFlexGrow(s.flexGrow);
  if (s.flexShrink !== undefined) node.setFlexShrink(s.flexShrink);
  if (s.flexBasis !== undefined) s.flexBasis === 'auto' ? node.setFlexBasisAuto() : node.setFlexBasis(s.flexBasis);
  if (s.flex !== undefined) node.setFlex(s.flex);
  if (s.padding !== undefined) node.setPadding(Yoga.EDGE_ALL, s.padding);
  if (s.paddingVertical !== undefined) node.setPadding(Yoga.EDGE_VERTICAL, s.paddingVertical);
  if (s.gap !== undefined) node.setGap(Yoga.GUTTER_ALL, s.gap);
}

function sheetViewportStyle(platform: string, screenHeight = 874, fraction = .9, keyboardHeight = 0, containerHeight = screenHeight) {
  const shared = (value: any) => ({ get: () => value, set() {} });
  const internal = {
    animatedAnimationState: shared({}), animatedContentGestureState: shared(0), animatedHandleGestureState: shared(0),
    animatedLayoutState: shared({ containerHeight }),
    animatedKeyboardState: shared({ status: keyboardHeight ? 1 : 2, heightWithinContainer: keyboardHeight }),
  };
  const ui = loadUI('ui/AppSheet.tsx', {
    'react-native': { View: 'View', Platform: { OS: platform }, useWindowDimensions: () => ({ width: 402, height: screenHeight }), StyleSheet: { create: (s: any) => s } },
    '@gorhom/bottom-sheet': { __esModule: true, default: 'BottomSheet', ANIMATION_CONFIGS: {}, KEYBOARD_STATUS: { SHOWN: 1, HIDDEN: 2 }, useBottomSheetInternal: () => internal },
    'react-native-gesture-handler': { State: { BEGAN: 2, ACTIVE: 4 } },
    'react-native-reanimated': { __esModule: true, default: { View: 'AnimatedView' }, useAnimatedReaction() {}, useSharedValue: shared,
      useAnimatedStyle: (fn: any) => fn(), withSpring: (value: number) => value, withTiming: (value: number) => value },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 62 }) },
    '@packages/app-core/presentation/drawerDesign': { drawerDesign, drawerShadeColors },
    './SheetScrollBridge': { SheetScrollProvider: 'Provider', useSheetScrollSurface() {} },
  }, platform);
  const app = ui.AppSheet({ open: true, embedded: true, height: fraction, onClose() {}, label: 'Close' });
  const sheet = app.type(app.props);
  const boundary = elements(sheet).find(el => el.type.name === 'SheetGestureBoundary');
  const view = boundary.type(boundary.props);
  return view.props.style;
}

function scrollViewportHeight(style: any, parentHeight: number, contentHeight: number, handleSpace = 0) {
  const root = Yoga.Node.create(), boundary = Yoga.Node.create(), body = Yoga.Node.create(), scroll = Yoga.Node.create(), content = Yoga.Node.create();
  root.setWidth(402); root.setHeight(parentHeight);
  apply(boundary, style);
  body.setFlex(1); body.setMinHeight(0); body.setMargin(Yoga.EDGE_TOP, handleSpace);
  // RN ScrollView's baseVertical style plus the app's style={{flex:1}}.
  scroll.setFlex(1); scroll.setFlexGrow(1); scroll.setFlexShrink(1); scroll.setOverflow(Yoga.OVERFLOW_SCROLL);
  content.setHeight(contentHeight);
  root.insertChild(boundary, 0); boundary.insertChild(body, 0); body.insertChild(scroll, 0); scroll.insertChild(content, 0);
  root.calculateLayout(402, parentHeight, Yoga.DIRECTION_LTR);
  const viewport = scroll.getComputedHeight(); root.freeRecursive(); return viewport;
}

test('native sheet viewport is bounded by its open snap even when its ancestor grows beyond the screen', () => {
  // Real iPhone trace: content=1294.67, UIScrollView viewport=1471.67,
  // sheet top=87.4 on an 874pt screen. UIKit therefore selected targetY=0.
  const contentHeight = 1294.6666259765625, oversizedAncestor = 1471.6666666666665;
  for (const platform of ['ios', 'android']) {
    const viewport = scrollViewportHeight(sheetViewportStyle(platform), oversizedAncestor, contentHeight);
    assert.ok(Math.abs(viewport - 786.6) < 1, `${platform}: viewport grew to ${viewport} instead of the sheet's 786.6pt`);
    assert.ok(contentHeight - viewport > 500, 'Long content must have a positive scroll range after releasing the finger');
  }
});

test('native sheet viewport fits shorter parents, compact sheets and changing screen sizes', () => {
  for (const platform of ['ios', 'android']) for (const screen of [568, 874, 932]) for (const fraction of [.55, .9]) {
    const expected = Math.min(screen - 62 - 8, screen * fraction);
    const style = sheetViewportStyle(platform, screen, fraction);
    for (const handleSpace of [0, 32]) {
      const full = scrollViewportHeight(style, screen * 2, 2000, handleSpace);
      assert.ok(Math.abs(full - (expected - handleSpace)) < 1, 'Content must fit the sheet after resizing');
      const reduced = scrollViewportHeight(style, 280, 2000, handleSpace);
      assert.ok(Math.abs(reduced - (280 - handleSpace)) < 1, 'Content must shrink with the keyboard-adjusted parent');
    }
  }
});

test('browser sheet viewport keeps the existing flex sizing', () => {
  const style = sheetViewportStyle('web');
  for (const height of [420, 760]) assert.equal(scrollViewportHeight(style, height, 1800), height);
});

test('keyboard constrains the native viewport even if the ancestor still reports excess height', () => {
  for (const platform of ['ios', 'android']) {
    const style = sheetViewportStyle(platform, 874, .9, 340);
    const viewport = scrollViewportHeight(style, 1471.6667, 1294.6667, 32);
    assert.ok(Math.abs(viewport - (874 - 340 - 32)) < 1, `Keyboard left an oversized ${viewport}pt viewport`);
    const compact = scrollViewportHeight(sheetViewportStyle(platform, 874, .5, 340), 1471.6667, 1294.6667, 32);
    assert.ok(Math.abs(compact - (437 - 32)) < 1, 'A compact sheet should stay at its requested height when it already fits above the keyboard');
  }
  // adjustResize has already reduced the native root; Gorhom reports zero
  // remaining keyboard height inside that container.
  const resized = sheetViewportStyle('android', 874, .9, 0, 534);
  assert.equal(scrollViewportHeight(resized, 1471.6667, 1294.6667, 32), 502);
});
function gridCardHeight(cardStyle: any, contentHeight: number, viewportHeight: number) {
  const root = Yoga.Node.create(), grid = Yoga.Node.create(), cell = Yoga.Node.create(), card = Yoga.Node.create(), content = Yoga.Node.create();
  root.setWidth(350); root.setHeight(viewportHeight); root.setFlexDirection(Yoga.FLEX_DIRECTION_COLUMN);
  grid.setFlexDirection(Yoga.FLEX_DIRECTION_ROW); grid.setFlexWrap(Yoga.WRAP_WRAP);
  cell.setWidth(350); apply(card, cardStyle); content.setHeight(contentHeight);
  root.insertChild(grid, 0); grid.insertChild(cell, 0); cell.insertChild(card, 0); card.insertChild(content, 0);
  root.calculateLayout(350, viewportHeight, Yoga.DIRECTION_LTR);
  const height = card.getComputedHeight(); root.freeRecursive(); return height;
}
function studioUI(file: string, extra: Record<string, unknown> = {}) {
  const text = (key: string) => key;
  const user = { id: 'organizer', role: 'organizer', username: 'QA' };
  return loadUI('studio/' + file + '.tsx', {
    'expo-linear-gradient': { LinearGradient: 'LinearGradient' },
    '@tanstack/react-query': { useQuery: () => ({}) },
    '@packages/app-core/studio/payments': studioPayments,
    '@packages/app-core/events/editorSections': editorSections,
    '@packages/app-core/studio/finance': studioFinance,
    '@packages/app-core/studio/filters': studioFilters,
    '@packages/app-core/studio/documents': documentFilters,
    './useStudioDesktop': { useStudioDesktop: () => false },
    './FlowProfile': { useStudioProfile: () => ({}) },
    './StudioRail': { useRailLock() {} },
    '../navigation/useNavbarScroll': { useNavbarScroll: () => ({}) },
    '../auth/AuthProvider': { useAuth: () => ({ user }) },
    '../ui/MotionPressable': { MotionPressable: 'MotionPressable' },
    '../profile/ProfileSettingsRow': { ProfileSettingsRow: 'ProfileSettingsRow' },
    '../dashboard/StudioBack': { StudioBackBoundary: 'StudioBackBoundary', useStudioBack: () => ({}) },
    '../dashboard/common': { useDashboardQuery: () => ({ data: [] }), useAction: () => ({}), Action: 'Action' },
    './flowTheme': { flowColors: { ...themeColors, pink: themeColors.accent }, useFlowLayout: () => ({
      wide: false, desktop: false, inset: 34, top: 54, bottom: 34, width: 390, height: 844, pad: 20,
    }) },
    './FlowControls': { FlowBack: 'FlowBack', RoundControl: 'RoundControl', useFlowText: () => ({ t: text, language: 'en' }) },
    ...extra,
  });
}

function workspace(entry: Function) {
  const node = entry({ events: [], exit() {} });
  return node.type(node.props);
}

test('native Studio invoicing provider rows fit their text instead of filling the phone height', () => {
  const tree = workspace(studioUI('FlowInvoicing').FlowInvoicing);
  const providers = elements(tree).filter(el => /^flow-billing-(oblio|smartbill)$/.test(el.props.testID));
  assert.equal(providers.length, 2);
  const { ProfileSettingsRow } = loadUI('profile/ProfileSettingsRow.tsx', {
    'react-native-reanimated': { useSharedValue: () => ({}), useAnimatedStyle: () => ({}), View: 'Animated' },
  });
  for (const provider of providers) {
    assert.equal(provider.type, 'ProfileSettingsRow');
    const button = elements(ProfileSettingsRow(provider.props)).find(el => el.props.testID === provider.props.testID);
    assert.ok(button);
    const row = button.props.style({ pressed: false });
    const padding = 2 * flatten(row).paddingVertical;
    for (const viewport of [568, 844, 932]) {
      const height = gridCardHeight(row, 84, viewport);
      assert.ok(height >= 96 && height <= 110, 'Provider row must stay compact on ' + viewport + 'pt screens');
      assert.equal(gridCardHeight(row, 156, viewport), 156 + padding, 'A taller provider label must fit');
    }
  }
});

test('long native event sheets expose fixed actions and reserve scroll space for them', () => {
  const event = { id: 'event', organizerId: 'other', title: 'Long event', description: 'Description. '.repeat(300), endTime: '2099-01-01', ticketTypes: [], lineup: [] };
  const dependencies = {
    '../data/queries': { useEvent: () => ({ data: event }) },
    '@packages/app-core/events/directions': { eventDirections },
    '../checkout/data': {checkoutTotals,validSelection:()=>false},
    '../auth/AuthProvider': {useAuth:()=>({user:{id:"viewer"},controller:{getToken:()=>null}})},
    '../checkout/privateTickets': {withUnlocks:(event:unknown)=>event},
    '../data/api': { ApiError: class extends Error {} },
    '../data/useEventClock': { useEventClock: () => 0 },
    '../data/events': { availableTickets: () => [], isLive: () => false, formatDate: () => 'Date' },
    '@tanstack/react-query': { useQuery: () => ({ data: {} }) },
    '../usePreferences': { usePreferences: () => ({ copy: (key: string) => key, saved: [], ready: true }) },
    '../ui/theme': { colors: {} },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 59, bottom: 34 }) },
    '../ui/AppSheet': { AppSheet: 'AppSheet' },
    '../ui/AppSheetScrollView': { AppSheetScrollView: 'AppSheetScrollView' },
    '../ui/ToastProvider': { useToast: () => ({ show() {} }) },
  };
  for (const platform of ['ios', 'android', 'web']) for (const presentation of ['sheet', 'page']) {
    const ui = loadUI('screens/EventScreen.tsx', dependencies, platform);
    const tree = ui.EventScreen({ route: { params: { id: event.id, presentation } }, navigation: {} });
    const scroller = elements(tree).find(el => el.props.testID === 'event-content');
    assert.ok(scroller);
    assert.ok(!elements(tree).some(el => el.props.testID === 'event-page-location'),
      'An event without coordinates must not display a directions link');
    const nativeSheet = platform !== 'web' && presentation === 'sheet';
    assert.equal(scroller.props.enableFooterMarginAdjustment === true, nativeSheet, 'Only native sheets reserve space for their overlaid footer');
    if (nativeSheet) {
      const sheet = elements(tree).find(el => el.type === 'AppSheet');
      assert.equal(sheet?.props.footer?.props.testID, 'event-actions', 'Native actions must use the dedicated fixed footer');
      assert.equal(elements(tree).some(el => el.props.testID === 'event-actions'), false, 'A long scroll container must not determine action-bar placement');
    } else {
      assert.equal(elements(tree).filter(el => el.props.testID === 'event-actions').length, 1, 'Pages and browser sheets retain their single flex footer');
    }
  }
});
test('Studio finance breakdown and activity rows remain compact on short and tall phones', () => {
  const tree = elements(workspace(studioUI('FlowFinance').FlowFinance));
  const summary = tree.find(el => el.type?.name === 'Breakdown');
  assert.ok(summary);
  const card = summary.type(summary.props);
  assert.equal(card.type, 'LinearGradient');
  const rows = tree.filter(el => /^flow-finance-(revenue|refunds|commission|stripe)$/.test(el.props.testID));
  assert.equal(rows.length, 4);
  for (const viewport of [568, 844, 932]) {
    assert.equal(gridCardHeight(card.props.style, 190, viewport), 267);
    assert.equal(gridCardHeight(card.props.style, 310, viewport), 348);
    for (const row of rows) assert.equal(gridCardHeight(row.props.style, 68, viewport), 68);
  }
});

function editorFixture(event?: unknown) {
  const { hooks } = require('../../pulse-app/scripts/helpers/qaHarness.cjs');
  const h = hooks();
  const react = { ...React, ...h.react };
  const editorDeps = {
    react: { __esModule: true, default: react, ...react },
    '@react-native-async-storage/async-storage': { getItem: async () => null },
    '@tanstack/react-query': { useQuery: () => ({ data: event }) },
    '@packages/app-core/events/constants': eventConstants,
    '@packages/app-core/events/dashboardEvents': dashboardEvents,
    '../data/events': { categories: ['TECHNO'] },
    '../ui/KeyboardForms': { FormScrollView: 'FormScrollView', KeyboardFooter: 'KeyboardFooter' },
    './editorDraft': studioEditor,
    './editorDraftKey': { studioDraftPrefix: () => 'draft.' },
    './StudioEditorControls': { EditorFocus: React.createContext(null), EditorAction: 'EditorAction', EditorField: 'EditorField',
      EditorPoster: 'EditorPoster', EditorTarget: 'EditorTarget', e: {}, displayDate: () => '', summary: () => '',
      useEditorText: () => ({ t: (key: string) => key, copy: (key: string) => key, language: 'en' }) },
  };
  const steps = studioUI('StudioEditorSteps', editorDeps);
  return { h, steps, editorDeps };
}

test('a clean event editor lets iOS pop the whole editor from later steps, including after reverting a change', async () => {
  const { settle } = require('../../pulse-app/scripts/helpers/qaHarness.cjs');
  const event = { ...emptyEvent(), id: 'existing', organizerId: 'organizer', title: 'After hours',
    status: 'published', startTime: '2099-06-02T18:00:00Z', endTime: '2099-06-03T02:00:00Z' };
  const { h, editorDeps, steps } = editorFixture(event);
  let preventPop = false;
  const { FlowEditor } = studioUI('FlowEditor', {
    ...editorDeps, './StudioEditorSteps': steps, './StudioPages': { StudioPages: 'StudioPages' },
    '../dashboard/common': { useDashboardQuery: () => ({}), useAction: () => ({ clear() {} }) },
    '../dashboard/StudioBack': { StudioBackBoundary: 'StudioBackBoundary',
      useStudioBack: (active: boolean, back: () => void, guard: boolean) => {
        preventPop = active && guard;
        return { back };
      } },
  });
  const root = FlowEditor({ event, exit() {} });
  const render = (step: number) => h.render(() => {
    const stack = root.type(root.props);
    const page = stack.props.children({ current: { step }, focused: true });
    return elements(page.type(page.props));
  });
  render(0);
  assert.equal(preventPop, true, 'waiting for a saved draft');
  await settle();
  const update = render(0).find((el: any) => el.type === steps.DetailsStep).props.update;
  for (const step of [1, 2]) {
    render(step);
    assert.equal(preventPop, false, 'a previous form step must not consume the native POP');
  }
  update({ title: 'Changed' });
  render(2);
  assert.equal(preventPop, true, 'protect unsaved edits');
  update({ title: event.title });
  render(2);
  assert.equal(preventPop, false, 'restoring the exact original clears the guard');
  h.unmount();
});

test('Studio creation and templates keep four compact steps and one action outside keyboard-aware scrolling', async () => {
  const {settle} = require('../../pulse-app/scripts/helpers/qaHarness.cjs');
  for (const event of [undefined, { ...emptyEvent(), id: 'past', organizerId: 'organizer', title: 'After hours', status: 'completed',
    endTime: '2020-06-02T18:00:00Z' }]) {
    const { h, steps, editorDeps } = editorFixture(event);
    const { FlowEditor } = studioUI('FlowEditor', { ...editorDeps, './StudioEditorSteps': steps });
    const root = FlowEditor({ event, template: !!event, exit() {} });
    const render = () => h.render(() => {
      const page = root.type(root.props);
      assert.equal(page.type.name, 'EditorPage', 'Creation and templates use the single-page stepper');
      return page.type(page.props);
    });
    render();
    await settle();
    const tree = elements(render());
    const scroll = tree.find(el => el.type === 'FormScrollView');
    const footer = tree.find(el => el.type === 'KeyboardFooter');
    assert.ok(scroll && footer);
    const step = elements(scroll).find(el => el.type === steps.DetailsStep);
    assert.ok(step);
    const fields = elements(step.type(step.props));
    assert.equal(fields.find(el => el.props.id === 'name')?.props.value, event?.title ?? '');
    const progress = tree.filter(el => /^flow-step-/.test(el.props.testID));
    assert.equal(progress.length, 4);
    assert.ok(progress.every(el => elements(el).some(part => flatten(part.props.style).height === 4)),
      'Each step should have a compact visual indicator inside its tap target');
    assert.equal(elements(scroll).some(el => el.props.id === 'flow-advance'), false);
    assert.equal(elements(footer).filter(el => el.props.id === 'flow-advance').length, 1);
    assert.ok(scroll.props.bottomOffset >= 70);
    assert.ok(flatten(tree.find(el => el.props.testID === 'flow-editor')?.props.style).paddingBottom >= 34);
    h.unmount();
  }
});

test('mobile promotion CTR fills its row below the two counts', () => {
  const { StudioMetrics } = loadUI('dashboard/FinancialUi.tsx');
  const items = financialStudio.campaignMetrics([{ impressionsCount: 36830, clicksCount: 1904 }], 'ro');
  const tree = StudioMetrics({ items });
  const row = flatten(tree.props.style);
  const root = Yoga.Node.create();
  root.setWidth(350);
  root.setFlexDirection(row.flexDirection === 'row' ? Yoga.FLEX_DIRECTION_ROW : Yoga.FLEX_DIRECTION_COLUMN);
  root.setFlexWrap(row.flexWrap === 'wrap' ? Yoga.WRAP_WRAP : Yoga.WRAP_NO_WRAP);
  root.setGap(Yoga.GUTTER_COLUMN, row.columnGap);
  root.setGap(Yoga.GUTTER_ROW, row.rowGap);
  const cards = React.Children.toArray(tree.props.children).map((child: any, i) => {
    const node = Yoga.Node.create();
    apply(node, child.props.style);
    root.insertChild(node, i);
    return node;
  });
  root.calculateLayout(350, undefined, Yoga.DIRECTION_LTR);
  const rects = cards.map(node => node.getComputedLayout());
  root.freeRecursive();
  assert.equal(rects.length, 3);
  assert.equal(rects[0]!.top, rects[1]!.top);
  assert.equal(rects[0]!.width, rects[1]!.width);
  assert.equal(rects[2]!.width, 350);
  assert.ok(rects[2]!.top > rects[0]!.top);
});

test('promotion choices and Studio organizer account sections size to content on native', () => {
  const promo = loadUI('dashboard/Promotions.tsx').Promotions({ initialCreate: true, events: [], profile: { verificationStatus: 'approved' } });
  const profile = elements(studioUI('FlowProfile').FlowProfile({ account: 'QA', tools: true, exit() {} }));
  const sections = profile.filter(el => el.type?.name === 'Rows').map(el => el.type(el.props));
  assert.equal(sections.length, 2);
  assert.deepEqual(sections.map(section => React.Children.count(section.props.children)), [3, 2]);
  for (const section of sections) {
    assert.equal(section.props.style.backgroundColor, themeColors.profilePanel);
    assert.equal(section.props.style.borderCurve, 'continuous');
    React.Children.forEach(section.props.children, (row: any, i) => {
      assert.equal(row.type, 'ProfileSettingsRow');
      assert.equal(row.props.separator, i > 0);
      assert.match(row.props.tileColor, /^#[a-f0-9]{6}$/i);
    });
  }
  const edit = profile.find(el => el.props.testID === 'flow-profile-edit');
  assert.ok(edit);
  const choices = elements(promo).filter(el => el.type?.name === 'Grid').flatMap(el => React.Children.toArray(el.props.children) as any[]);
  assert.ok(choices.length >= 5);
  for (const [name, cards] of [['promotions', choices], ['profile', [edit, ...sections]]] as const) {
    for (const card of cards) {
      const short = gridCardHeight(card.props.style, 96, 568), tall = gridCardHeight(card.props.style, 96, 932);
      assert.ok(short < 230 && tall < 230, `${name} card grew to ${short}/${tall}px`);
      assert.equal(short, tall, `${name} card depends on viewport height`);
    }
  }
});

test('promotion creation binds only to an explicitly selected eligible edition', () => {
  const selected = { id: 'target', title: 'Same title', startTime: '2035-02-01T22:00:00Z', endTime: '2035-02-02T03:00:00Z', status: 'published' };
  const plans = [{ id: 'one_day', days: 1, amountRon: 50, placement: 'home_banner' }];
  const { Promotions } = loadUI('dashboard/Promotions.tsx', {
    './data': { promotionDates },
    '../data/useEventClock': { useEventClock: () => Date.parse('2035-01-30T12:00:00Z') },
    './common': { dColors: {}, useDashboardQuery: (path: string) => ({ data: path.endsWith('/plans') ? plans : [] }), Action: 'Action', Field: 'Field', Select: 'Select' },
  });
  for (const id of [undefined, 'draft', 'missing', 'target']) {
    const tree = Promotions({ initialCreate: true, initialEventId: id, events: [
      { ...selected, id: 'other' }, { ...selected, id: 'draft', status: 'draft' }, selected,
    ] });
    const picker = elements(tree).find(el => el.type === 'Select' && el.props.label === 'promotions.event');
    assert.equal(picker.props.value, id === 'target' ? 'target' : '');
    assert.equal(picker.props.options.length, 2);
  }
});

test('ordinary native sheet touches leave scroll unlocking and animation ownership to Gorhom', () => {
  let stopped = 0;
  const shared = (value: any) => ({ get: () => value, set: (next: any) => { value = typeof next === 'function' ? next(value) : next; } });
  const internal = {
    animatedAnimationState: shared({ status: 1, nextPosition: 84, nextIndex: 0, source: 1 }),
    animatedContentGestureState: shared(0), animatedHandleGestureState: shared(0),
    animatedLayoutState: shared({ containerHeight: 844 }), animatedKeyboardState: shared({ status: 2, heightWithinContainer: 0 }),
    stopAnimation: () => { stopped++; }, animateToPosition() {},
  };
  const ui = loadUI('ui/AppSheet.tsx', {
    '@gorhom/bottom-sheet': { __esModule: true, default: 'BottomSheet', ANIMATION_CONFIGS: {}, KEYBOARD_STATUS: { SHOWN: 1, HIDDEN: 2 }, ANIMATION_STATUS: { RUNNING: 1, STOPPED: 0 }, useBottomSheetInternal: () => internal },
    'react-native-gesture-handler': { State: { BEGAN: 2, ACTIVE: 4 } },
    'react-native-reanimated': { __esModule: true, default: { View: 'AnimatedView' }, runOnUI: (fn: any) => fn, useAnimatedReaction() {}, useSharedValue: shared,
      useAnimatedStyle: (fn: any) => fn(), withSpring: (value: number) => value, withTiming: (value: number) => value },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0 }) },
    '@packages/app-core/presentation/drawerDesign': { drawerDesign, drawerShadeColors },
    './SheetScrollBridge': { SheetScrollProvider: 'Provider', useSheetScrollSurface() {} },
  });
  const footer = React.createElement('View', { testID: 'event-actions' });
  const app = ui.AppSheet({ open: true, embedded: true, onClose() {}, label: 'Close', footer });
  const sheet = app.type(app.props);
  const boundary = elements(sheet).find(el => el.type.name === 'SheetGestureBoundary');
  assert.ok(boundary);
  const view = boundary.type(boundary.props);
  view.props.onTouchStart?.();
  assert.equal(stopped, 0, 'A plain touch stopped the sheet short of its expanded snap and kept native scrolling locked');
  const bottomSheet = elements(sheet).find(el => el.type === 'BottomSheet');
  assert.equal(typeof bottomSheet?.props.footerComponent, 'function', 'Actions must be positioned by the native sheet footer, outside scrolling content');
  assert.equal(sheet.props.value, footer, 'The stable footer receives the current actions');
  const updated = app.type({ ...app.props, footer: React.createElement('View') });
  assert.equal(elements(updated).find(el => el.type === 'BottomSheet')?.props.footerComponent, bottomSheet.props.footerComponent, 'Refreshing tickets must not remount the footer');
});

test('native sheet handle dismisses on tap without a diagnostic long-press action', () => {
  let closed = 0;
  const pan = new Proxy({}, { get: () => () => pan });
  const ui = loadUI('ui/AppSheet.tsx', {
    'react-native': { View: 'View', Pressable: 'Pressable', Platform: { OS: 'ios' },
      useWindowDimensions: () => ({ height: 844 }), StyleSheet: { create: (s: any) => s } },
    '@gorhom/bottom-sheet': { __esModule: true, default: 'BottomSheet', ANIMATION_CONFIGS: {}, useBottomSheetGestureHandlers: () => ({ handlePanGestureHandler: {} }) },
    'react-native-gesture-handler': { Gesture: { Pan: () => pan }, GestureDetector: 'GestureDetector' },
    'react-native-reanimated': { __esModule: true, default: { View: 'AnimatedView' } },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 59 }) },
    '@packages/app-core/presentation/drawerDesign': { drawerDesign, drawerShadeColors },
    './SheetScrollBridge': { SheetScrollProvider: 'Provider' },
  });
  const app = ui.AppSheet({ open: true, embedded: true, label: 'Close', onClose() {} });
  const sheet = app.type(app.props);
  const overlay = elements(sheet).find(el => el.type.name === 'SheetHandleOverlay');
  assert.ok(overlay);
  const tree = overlay.type({ ...overlay.props, onClose: () => closed++ });
  const handle = elements(tree).find(el => el.props.testID === 'sheet-handle');
  assert.equal(handle.props.onLongPress, undefined);
  handle.props.onPress();
  assert.equal(closed, 1, 'An ordinary tap must still dismiss normally');
});
