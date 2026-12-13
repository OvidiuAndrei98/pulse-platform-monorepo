import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { studioHistoryGroups } from "@packages/app-core/studio/filters";

const { hooks, modules, find } = require("../../pulse-app/scripts/helpers/qaHarness.cjs");

function fixture(width: number) {
  const h = hooks();
  const shared = {
    react: h.react,
    "react-native": {
      Platform: { OS: "ios" }, Modal: "Modal", Pressable: "Pressable", ScrollView: "ScrollView",
      View: "View", KeyboardAvoidingView: "KeyboardAvoidingView", Keyboard: { dismiss() {} },
      StyleSheet: { create: (styles: object) => styles }, useWindowDimensions: () => ({ width, height: 844, fontScale: 1 }),
    },
    "react-native-safe-area-context": { useSafeAreaInsets: () => ({ top: 54, bottom: 34, right: 0, left: 0 }) },
    "lucide-react-native": { X: "Close", ChevronLeft: "Back", ChevronRight: "Next" },
    "../usePreferences": { usePreferences: () => ({ copy: (key: string) => key }) },
  };
  const modal = modules({
    ...shared, "./theme": { colors: {}, tokens: { radius: {} } }, "./Text": { Text: "Text" },
    "./ActionButton": { ActionButton: "ActionButton" }, "./useReducedMotionPreference": { useReducedMotionPreference: () => true },
    "./AppSheet": { AppSheet: "AppSheet" }, "./AppSheetScrollView": { AppSheetScrollView: "AppSheetScrollView" },
  }).load(path.resolve(__dirname, "../src/ui/AppModal.tsx"));
  const filters = modules({
    ...shared, "../ui/AppSheet": { AppSheet: "AppSheet" }, "../ui/AppSheetScrollView": { AppSheetScrollView: "AppSheetScrollView" },
    "../ui/AppModal": modal, "../ui/Text": { Text: "Text" }, "../ui/MotionPressable": { MotionPressable: "MotionPressable" },
    "../ui/FormInput": { FormInput: "FormInput" }, "../ui/useReducedMotionPreference": { useReducedMotionPreference: () => true },
    "./StudioFilterDates": { StudioFilterDates: "Dates" },
    "./flowTheme": { flowColors: {}, useFlowLayout: () => ({ width, height: 844, wide: width >= 700 }) },
  }).load(path.resolve(__dirname, "../src/studio/StudioFilterPanel.tsx"));
  return { h, ...modal, ...filters };
}

test("phone actions share AppSheet, block dismissal during work and wait for the sheet to finish closing", () => {
  const { h, AppModal } = fixture(390);
  let closed = 0;
  const draw = (dismissible: boolean) => h.render(() => {
    const body = AppModal({ presentation: "sheet", open: true, title: "Test", dismissible, onClose: () => closed++ });
    return body.type(body.props);
  });
  const busy = draw(false);
  assert.equal(busy.type, "AppSheet");
  assert.equal(busy.props.animateOnMount, false);
  assert.equal(busy.props.dismissible, false);
  assert.equal(busy.props.children.type, "AppSheetScrollView");
  busy.props.onRequestClose();
  assert.equal(draw(false).props.closing, false);
  draw(true).props.onRequestClose();
  assert.equal(closed, 0);
  assert.equal(draw(true).props.closing, true);
  draw(true).props.onClose();
  assert.equal(closed, 1);
});

test("mobile filters use the shared scroll, safe inset and attached footer and commit only once", () => {
  const { h, StudioFilterPanel } = fixture(320);
  const applied: string[] = [];
  let closed = 0;
  const draw = () => h.render(() => StudioFilterPanel({
    groups: studioHistoryGroups("en"), values: {}, title: "Check-ins", count: () => null,
    onApply: (next: { minutes: string }) => applied.push(next.minutes), onClose: () => closed++,
  }));
  const sheet = draw();
  assert.equal(sheet.type, "AppSheet");
  assert.equal(sheet.props.maxSurfaceWidth, 304);
  assert.equal(sheet.props.bottomInset, 34);
  assert.ok(find(sheet, (node: any) => node.type === "AppSheetScrollView"));
  find(sheet, (node: any) => node.props?.testID === "studio-choice-minutes-15").props.onPress();
  assert.deepEqual(applied, []);
  const apply = find(draw().props.footer, (node: any) => node.props?.testID === "studio-apply-filters");
  apply.props.onPress();
  apply.props.onPress();
  assert.deepEqual(applied, ["15"]);
  assert.equal(closed, 0);
  assert.equal(draw().props.closing, true);
  draw().props.onClose();
  assert.equal(closed, 1);
});

test("wide filters reuse the existing modal and honor the anchor instead of opening a phone sheet", () => {
  const { h, StudioFilterPanel, AppModal } = fixture(1194);
  let closed = 0;
  const props = {
    groups: studioHistoryGroups("en"), values: {}, title: "Check-ins", count: () => null,
    onApply() { assert.fail("dismissing a draft cannot apply changes"); }, onClose: () => closed++,
    anchor: { current: { measureInWindow(fn: Function) { fn(920, 180, 44, 44); } } },
  };
  const draw = () => h.render(() => StudioFilterPanel(props));
  assert.equal(draw().type, AppModal);
  const panel = draw();
  assert.equal(panel.props.popover.testID, "studio-filter-popover");
  const placement = Object.assign({}, ...panel.props.popover.style);
  assert.equal(placement.top, 232);
  assert.equal(placement.right, 230);
  panel.props.popover.onRequestClose();
  assert.equal(closed, 1);
});
