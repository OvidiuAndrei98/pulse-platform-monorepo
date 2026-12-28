import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import * as wardrobe from "@packages/app-core/wardrobe/model";
import * as flow from "@packages/app-core/wardrobe/flow";

const { hooks, modules, deferred, settle, find } = require("../../pulse-app/scripts/helpers/qaHarness.cjs");
const named = (tree: any, id: string) => find(tree, (n: any) => n.props.testID === id);
const kind = (tree: any, type: string) => find(tree, (n: any) => n.type === type);
const label = (tree: any, key: string) =>
  find(tree, (n: any) => n.type === "Text" && n.props.children === key);

function fixture(page: "FlowScanner" | "DeskOperation", mode = "receive") {
  const h = hooks();
  const screen = { active: true };
  const observers = new Map<string, () => void>();
  const camera = { permission: null as { granted: boolean; canAskAgain: boolean } | null };
  const pending = deferred();
  const calls: unknown[][] = [];
  const submit = (...args: unknown[]) => {
    calls.push(args);
    return pending.promise;
  };
  const overview = {
    accepting: true,
    title: "Test event",
    deposits: [],
    zones: ["A", "B"].map((id) => ({ id, name: id, enabled: true, kind: "any", capacity: 10, occupied: 0 })),
  };
  const controller = {
    reading:true,
    event: { id: "test", title: overview.title, endTime: "2099-01-01" },
    events: {},
    focused: true,
    foreground: true,
    authenticated: true,
    totals: {},
    copy: (key: string) => key,
    submit,
  };
  const keyboard = {
    visible: false,
    dismiss() {},
    isVisible: () => keyboard.visible,
    addListener(event: string, handler: () => void) {
      observers.set(event, handler);
      return {
        remove() {
          observers.delete(event);
        },
      };
    },
  };
  const { load } = modules({
    react: h.react,
    "react-native": {
      Platform: { OS: "ios" },
      StyleSheet: { create: (s: object) => s },
      Keyboard: keyboard,
      View: "View",
      Pressable: "Pressable",
      Switch: "Switch",
      ScrollView: "ScrollView",
      TextInput: "TextInput",
      KeyboardAvoidingView: "KeyboardAvoidingView",
      ActivityIndicator: "ActivityIndicator",
    },
    "react-native-reanimated": {
      default: { View: "AnimatedView" },
      useSharedValue: (value: number) => h.react.useRef({ value }).current,
      useAnimatedStyle: (read: Function) => read(),
      withTiming: (value: number) => value,
    },
    "../screens/useSearchKeyboardEvents": { useSearchKeyboardEvents() {} },
    "react-native-keyboard-controller": { KeyboardGestureArea: "KeyboardGestureArea" },
    "@react-navigation/native": { usePreventRemove() {}, useNavigation:()=>({addListener:()=>()=>{}}) },
    "../data/useEventClock": { useEventClock:()=>Date.now() },
    "./GateFeedback": { GateFeedback:"GateFeedback" },
    "./GateActivity": { GateActivity:"GateActivity" },
    "./FlowRoster": {},
    "../ui/theme": {colors:{}},
    "react-native-qrcode-svg": {},
    "expo-clipboard": {},
    "@tanstack/react-query": { useQuery: () => ({}), useQueryClient: () => ({}) },
    "expo-camera": {
      CameraView: "Camera",
      useCameraPermissions: () => [camera.permission, null, async () => {}],
    },
    "expo-crypto": { randomUUID() {} },
    "expo-linear-gradient": { LinearGradient: "Gradient" },
    "lucide-react-native": {},
    "@packages/app-core/wardrobe/model": wardrobe,
    "@packages/app-core/wardrobe/flow": flow,
    "../auth/AuthProvider": { useAuth: () => ({ controller: { getToken() {} } }) },
    "../scanner/useScannerController": { useScannerController: () => controller },
    "../scanner/useGateExperience": { useGateExperience: () => ({ settings: {} }) },
    "../scanner/runtime": {},
    "../scanner/ScannerGateDialogs": { ScannerFrame: "Frame" },
    "../dashboard/StudioBack": {
      useStudioBack: (_: boolean, back: Function) => ({ back }),
      useStudioBackStep() {},
      StudioBackBoundary: "Boundary",
    },
    "../ui/Logo": {},
    "../ui/GlassPressable": { GlassPressable: "Glass" },
    "../ui/GlassInputSurface": { GlassInputSurface: "InputSurface" },
    "../ui/AppModal": {},
    "../ui/common": {},
    "../ui/Text": { Text: "Text" },
    "../ui/FormInput": { FormInput: "FormInput" },
    "../ui/KeyboardForms": { FormScrollView: "FormScrollView", KeyboardFooter: "KeyboardFooter" },
    "../usePreferences": { usePreferences: () => ({ copy: (key: string) => key }) },
    "./FlowHome": {},
    "./DesktopScans": { DesktopScans: "DesktopScans" },
    "./StudioRail": { useRailLock() {} },
    "./useStudioPresence": { useStudioPresence() {} },
    "./StudioFilters": {},
    "./FlowControls": {
      useFlowText: () => ({ t: (key: string) => key }),
      FlowBack: "Back",
      StudioCapsule: "Capsule",
    },
    "./flowTheme": {
      flowColors: {},
      useFlowLayout: () => ({ width: 390, height: 844, inset: 34, top: 54, pad: 20 }),
    },
  });
  const render = load(path.resolve(__dirname, "../src/studio/" + page + ".tsx"))[page==="FlowScanner"?"GateCamera":page];
  const draw = () =>
    h.render(() =>
      render({
        id: "test",
        active: screen.active,
        gate:controller, account:{id:"test"}, present:screen.active, authorized:true, online:true,
        state: { overview, search: "" },
        mode,
        store: { reserve: submit, command: submit },
        exit: () => assert.fail("manual entry must not exit the selected event"),
      }),
    );
  function emit(name: string) {
    if (name === "keyboardDidShow") keyboard.visible = true;
    if (name === "keyboardDidHide") keyboard.visible = false;
    observers.get(name)?.();
  }
  return { draw, emit, calls, pending, camera, h, screen };
}

test("camera preview stays fixed and the glass ticket lookup stays inside a single row", () => {
  const { draw, camera } = fixture("FlowScanner");
  camera.permission = { granted: true, canAskAgain: true };
  const page = draw();
  const preview = named(page, "flow-camera-preview");
  assert.ok(kind(preview, "Frame"));
  assert.ok(!kind(preview, "ScrollView"));
  assert.ok(named(page, "flow-camera-event"));
  const lookup = Object.assign({}, ...named(page, "flow-camera-find").props.style);
  assert.equal(lookup.minHeight, 52);
  assert.equal(lookup.flex, 1);
  assert.equal(find(page, (n: any) => n.props.accessibilityRole === "switch")?.props.accessibilityLabel,"flash");
  named(page, "flow-camera-settings").props.onPress();
  const options = draw();
  assert.ok(named(options,"flow-camera"),"Settings preserve the preview");
  assert.equal(named(options,"flow-camera").props.onBarcodeScanned, undefined);
  for (const key of ["sound", "vibration"]) {
    assert.ok(find(options, (n: any) => n.type === "Switch" && n.props.accessibilityLabel === key));
  }
});

test("scanner keeps the header and paused frame outside the keyboard footer during partial and complete hides", () => {
  const { draw, emit, calls, camera, h } = fixture("FlowScanner");
  camera.permission = { granted: true, canAskAgain: true };
  for (let i = 0; i < 10; i++) {
    const initial = draw();
    assert.equal(kind(initial, "Frame").props.active, true);
    const input = named(initial, "flow-manual-code");
    input.props.onFocus();
    emit("keyboardDidShow");
    const typing = draw();
    assert.equal(kind(typing, "Frame")?.props.active, false);
    assert.ok(!kind(typing, "KeyboardAvoidingView"));
    assert.ok(!named(kind(typing, "ScrollView"), "flow-camera-back"));
    const footer = kind(typing, "KeyboardFooter");
    assert.ok(named(footer, "flow-manual-code") && named(footer, "flow-verify"));
    named(initial, "flow-camera").props.onBarcodeScanned({ data: "ignored" });
    emit("keyboardWillHide");
    emit("keyboardDidShow");
    assert.equal(kind(draw(), "Frame").props.active, false);
    input.props.onBlur();
    assert.equal(kind(draw(), "Frame").props.active, false);
    emit("keyboardDidHide");
    assert.equal(kind(draw(), "Frame").props.active, true);
    assert.deepEqual(calls, []);
  }
  h.unmount();
});

test("scanner retains partial input until explicit resume, and rapid Verify taps submit once", () => {
  const { draw, camera, calls, emit } = fixture("FlowScanner");
  camera.permission = { granted: true, canAskAgain: true };
  const input = () => named(draw(), "flow-manual-code").props;
  input().onFocus();
  emit("keyboardDidShow");
  input().onChangeText("scan");
  input().onBlur();
  emit("keyboardDidHide");
  assert.equal(input().value, "scan");
  assert.equal(named(draw(), "flow-camera").props.onBarcodeScanned, undefined);
  assert.deepEqual(calls, []);
  named(draw(), "flow-camera-resume").props.onPress();
  assert.equal(input().value, "");
  assert.equal(kind(draw(), "Frame").props.active, true);
  input().onFocus();
  emit("keyboardDidShow");
  input().onChangeText("123456789012");
  assert.equal(input().value,"1234 5678 9012");
  const verify = named(draw(), "flow-verify");
  input().onSubmitEditing();
  verify.props.onPress();
  assert.deepEqual(calls, [["1234 5678 9012", "manual"]]);
});

test("the installed sticky footer keeps Verify above a simulated opening, cancelled drag and full hide", () => {
  const keyboard = { height: { value: 0 }, progress: { value: 0 } };
  const sticky = modules({
    react: { forwardRef: (render: Function) => render, useMemo: (get: Function) => get() },
    "react-native-reanimated": {
      default: { View: "AnimatedView" },
      interpolate(progress: number, _: unknown, [closed, open]: [number, number]) {
        return closed + progress * (open - closed);
      },
    },
    "../../hooks": { useReanimatedKeyboardAnimation: () => keyboard },
    "../../reanimated": { useAnimatedStyle: (read: Function) => read() },
  }).load(
    path.resolve(
      __dirname,
      "../node_modules/react-native-keyboard-controller/src/components/KeyboardStickyView/index.tsx",
    ),
  ).default;
  for (const page of ["FlowScanner", "DeskOperation"] as const) {
    const { draw, camera } = fixture(page);
    camera.permission = { granted: true, canAskAgain: true };
    const desk = page === "DeskOperation";
    if (desk) named(draw(), "flow-op-manualProfile").props.onPress();
    else named(draw(), "flow-manual-code").props.onFocus();
    const tree = draw();
    const wrapper = find(tree, (n: any) => n.type?.name === "ScanKeyboardArea");
    const area = wrapper.type(wrapper.props);
    const footer = kind(tree, "KeyboardFooter");
    const field = named(footer, desk ? "flow-profile-code" : "flow-manual-code");
    assert.ok(find(tree, (n: any) => n.props.keyboardDismissMode === "interactive"));
    assert.equal(area.props.textInputNativeID, field.props.nativeID);
    assert.equal(area.props.offset, 0);
    // Each manual footer is now the last row, with only the 34pt inset below.
    const closedGap = 34;
    for (const progress of [0, 0.4, 0.9, 1, 0.88, 0.7, 0.94, 1, 0.6, 0.21, 0]) {
      keyboard.height.value = -340 * progress;
      keyboard.progress.value = progress;
      const style = sticky(footer.props, null).props.style[1];
      const shift = style.transform[0].translateY;
      const gap = closedGap + keyboard.height.value - shift;
      assert.ok(gap >= 8 - 1e-6 && gap <= closedGap);
      if (progress === 1) assert.equal(gap, 8);
      if (progress === 0) assert.equal(shift, 0);
    }
  }
});

test("desk distinguishes pending, denied and granted camera permission, including after Settings", async () => {
  const { draw, camera, screen } = fixture("DeskOperation");
  assert.ok(!named(draw(), "flow-op-permission"));
  assert.ok(!named(draw(), "flow-op-settings"));
  assert.ok(named(draw(), "flow-op-manualProfile"));
  camera.permission = { granted: false, canAskAgain: true };
  assert.ok(named(draw(), "flow-op-permission"));
  camera.permission = { granted: false, canAskAgain: false };
  assert.ok(named(draw(), "flow-op-settings"));
  screen.active = false;
  draw();
  screen.active = true;
  assert.ok(!named(draw(), "flow-op-settings"));
  camera.permission = { granted: true, canAskAgain: true };
  await settle();
  assert.ok(!named(draw(), "flow-op-permission"));
  find(draw(), (n: any) => n.props.accessibilityRole === "radio").props.onPress();
  assert.ok(kind(draw(), "Camera"));
});

test("a stale camera callback cannot submit the same successful drop off again", async () => {
  const { draw, calls, pending, camera } = fixture("DeskOperation");
  camera.permission = { granted: true, canAskAgain: true };
  find(draw(), (n: any) => n.props.accessibilityRole === "radio").props.onPress();
  const scan = kind(draw(), "Camera").props.onBarcodeScanned;
  const frame = { data: "glow://friend/12345678-0000-4000-8000-0123456789ab" };
  scan(frame);
  scan(frame);
  pending.resolve({});
  await settle();
  scan(frame);
  assert.equal(calls.length, 1);
});

test("a failed reservation keeps the entered profile code for a deliberate retry", async () => {
  const { draw, calls, pending, camera } = fixture("DeskOperation");
  camera.permission = { granted: false, canAskAgain: false };
  find(draw(), (n: any) => n.props.accessibilityRole === "radio").props.onPress();
  named(draw(), "flow-op-manualProfile").props.onPress();
  const code = "glow://friend/12345678-0000-4000-8000-0123456789ab";
  named(draw(), "flow-profile-code").props.onChangeText(code);
  named(draw(), "flow-op-verify").props.onPress();
  pending.resolve(null);
  await settle();
  assert.equal(named(draw(), "flow-profile-code").props.value, code);
  assert.equal(calls.length, 1);
  assert.equal(named(draw(), "flow-op-verify").props.disabled, false);
});

test("manual pickup only performs a lookup, even on a double tap", async () => {
  const { draw, calls, pending } = fixture("DeskOperation", "pickup");
  named(draw(), "flow-op-scanGuest").props.onPress();
  named(draw(), "flow-op-manualProfile").props.onPress();
  const code = "glow://friend/12345678-0000-4000-8000-0123456789ab";
  named(draw(), "flow-profile-code").props.onChangeText(code);
  named(draw(), "flow-profile-code").props.onSubmitEditing();
  assert.equal(calls.length, 0);
  const verify = named(draw(), "flow-op-verify").props;
  verify.onPress();
  verify.onPress();
  pending.resolve({ deposits: [] });
  await settle();
  assert.equal(calls.length, 1);
  const command = calls[0]?.[0];
  assert.ok(command && typeof command === "object");
  assert.deepEqual({ ...command }, { action: "lookup", code });
  assert.ok(named(draw(), "flow-op-scanGuest"));
});

test("desk preserves the event, zone and mixed items across modes and reserves only on Verify", async () => {
  const { draw, camera, calls, pending } = fixture("DeskOperation");
  camera.permission = { granted: true, canAskAgain: true };
  const press = (id: string) => named(draw(), id).props.onPress();
  const zone = find(draw(), (n: any) => n.props.accessibilityRole === "radio" && label(n, "B"));
  zone.props.onPress();
  press("flow-items");
  assert.ok(!label(draw(), "goBack"));
  for (const key of ["coat", "coat", "bag", "backpack", "backpack"]) {
    const quantities = find(draw(), (n: any) => n.type?.name === "Quantities");
    named(quantities.type(quantities.props), "flow-" + key + "-plus").props.onPress();
  }
  press("flow-items");
  const cameraNode = kind(draw(), "Camera");
  press("flow-op-manualProfile");
  const manual = draw();
  assert.ok(label(manual, "manualProfile") && label(manual, "profileCodeHint") && !label(manual, "guestQR"));
  assert.ok(label(manual, "Test event"));
  const footer = kind(manual, "KeyboardFooter");
  assert.ok(named(footer, "flow-profile-code") && named(footer, "flow-op-verify"));
  const code = "glow://friend/12345678-0000-4000-8000-0123456789ab";
  const input = named(footer, "flow-profile-code").props;
  input.onFocus?.();
  input.onChangeText(code);
  input.onBlur?.();
  cameraNode.props.onBarcodeScanned({ data: code });
  press("flow-op-scanQR");
  assert.ok(kind(draw(), "Camera"));
  press("flow-op-manualProfile");
  named(draw(), "flow-profile-code").props.onChangeText(code);
  assert.equal(calls.length, 0);
  const verify = named(draw(), "flow-op-verify");
  verify.props.onPress();
  verify.props.onPress();
  assert.equal(calls.length, 1);
  const first = calls[0];
  assert.ok(first);
  assert.equal(first[0], code);
  assert.equal(first[1], "B");
  const items = first[2];
  assert.ok(items && typeof items === "object");
  assert.deepEqual({ ...items }, { coat: 3, bag: 1, backpack: 2 });
  pending.resolve({});
  await settle();
  verify.props.onPress();
  assert.equal(calls.length, 1, "an already delivered press must not repeat a successful reservation");
  assert.ok(!named(draw(), "flow-profile-code"));
});
