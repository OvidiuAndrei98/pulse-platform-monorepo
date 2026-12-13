import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
const { modules, hooks } = require("../../pulse-app/scripts/helpers/qaHarness.cjs");

// Exercise the React event boundary. Native recognizer delivery still needs a device.
function surface(os: "ios" | "android", native = false) {
  const h = hooks();
  let toggle!: () => void;
  let background!: (state: string) => void;
  const failures: number[] = [];
  const fades: number[] = [];
  const env = modules({
    react: { ...h.react, useSyncExternalStore: (_subscribe: unknown, read: () => boolean) => read() },
    "react-native": {
      View: "View", Platform: { OS: os },
      DevSettings: { addMenuItem: (_name: string, handler: () => void) => { toggle = handler; } },
      AppState: { addEventListener: (_name: string, fn: typeof background) => { background = fn; return { remove() {} }; } },
    },
    expo: {
      requireOptionalNativeModule: (name: string) => native && name === "SpottrTouchVisualizer" ? {} : null,
      requireNativeView: () => "Anchor",
    },
    "react-native-screens": { FullWindowOverlay: "Window" },
    "react-native-gesture-handler": {
      GestureDetector: "Detector", useManualGesture: (config: object) => config,
      GestureStateManager: { fail: (tag: number) => failures.push(tag) },
    },
    "react-native-reanimated": {
      __esModule: true, default: { View: "Dot" },
      useSharedValue: (value: unknown) => h.react.useRef({ value }).current,
      useAnimatedStyle: (read: Function) => read,
      withTiming: (value: number, config: { duration: number }) => { fades.push(config.duration); return value; },
    },
  });
  const { TouchSurface } = env.load(path.resolve(__dirname, "../src/dev/TouchSurface.tsx"));
  return { render: () => h.render(() => TouchSurface({ children: "app" })).props,
    toggle, failures, fades, background: () => background("background") };
}

test("Expo Go observes touches in capture without claiming a responder and clears on interruption", () => {
  const app = surface("ios");
  assert.equal(app.render().onTouchStartCapture, undefined);
  app.toggle();
  const view = app.render();
  assert.equal(view.onStartShouldSetResponderCapture, undefined);
  const dot = view.children[1].props.children.props;
  assert.equal(dot.pointerEvents, "none");
  const style = dot.style[1];
  const finger = (pageX: number) => ({ nativeEvent: { touches: [{ pageX, pageY: 87 }] } });
  view.onTouchStartCapture(finger(27));
  assert.equal(style().opacity, 0.48);
  view.onTouchMoveCapture(finger(110));
  assert.equal(style().transform[0].translateX, 110);
  view.onTouchCancelCapture({ nativeEvent: { touches: [] } });
  assert.equal(style().opacity, 0);
  assert.deepEqual(app.fades, [150]);
  view.onTouchStartCapture(finger(120));
  app.background();
  assert.equal(style().opacity, 0);
  app.toggle();
  assert.equal(app.render().onTouchMoveCapture, undefined);
});

test("debug iOS uses just the native window observer and detaches it when turned off", () => {
  const app = surface("ios", true);
  app.toggle();
  const view = app.render();
  assert.equal(view.onTouchStartCapture, undefined);
  assert.equal(view.children[1].type, "Anchor");
  assert.equal(view.children[1].props.pointerEvents, "none");
  app.toggle();
  assert.equal(app.render().children[1], false);
});

test("Android observes movement and releases its manual handler without activating it", () => {
  const app = surface("android");
  assert.equal(app.render().gesture.enabled, false);
  app.toggle();
  const { gesture, children } = app.render();
  const dot = children.props.children[1].props;
  assert.equal(dot.pointerEvents, "none");
  assert.equal(gesture.cancelsJSResponder, false);
  assert.equal(gesture.cancelsTouchesInView, false);
  gesture.onTouchesDown({ allTouches: [{ x: 16, y: 120 }] });
  gesture.onTouchesMove({ allTouches: [{ x: 16, y: 460 }] });
  assert.equal(dot.style[1]().transform[1].translateY, 460);
  gesture.onTouchesUp({ numberOfTouches: 0, handlerTag: 17 });
  assert.deepEqual(app.failures, [17]);
  gesture.onFinalize();
  assert.equal(dot.style[1]().opacity, 0);
  assert.deepEqual(app.fades, [150]);
});
