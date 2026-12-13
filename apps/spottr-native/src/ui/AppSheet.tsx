import type { ViewInstance } from 'react-native';
import React, { createContext, useContext, useCallback, useEffect, useMemo, useRef } from 'react';
import { Modal, Platform, Pressable, StyleSheet, View, useWindowDimensions, type ViewStyle } from 'react-native';
import BottomSheet, { ANIMATION_CONFIGS, ANIMATION_SOURCE, ANIMATION_STATUS, KEYBOARD_STATUS, BottomSheetBackdrop, BottomSheetFooter, useBottomSheetGestureHandlers, useBottomSheetInternal, type BottomSheetBackdropProps, type BottomSheetFooterProps } from '@gorhom/bottom-sheet';
import { Gesture, GestureDetector, GestureHandlerRootView, State } from 'react-native-gesture-handler';
import Animated, { useAnimatedReaction, useAnimatedStyle, useSharedValue, withSpring, withTiming, type WithSpringConfig, type WithTimingConfig } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { drawerDesign, drawerShadeColors, type SheetSurfaceVariant } from '@packages/app-core/presentation/drawerDesign';
import { SheetScrollProvider, sheetGestureHandlersHook, useSheetScrollSurface } from './SheetScrollBridge';
import { colors } from './theme';

type Props = React.PropsWithChildren<{ open: boolean; closing?: boolean; dismissible?: boolean; onClose: () => void; onRequestClose?: () => void; onPresented?: () => void; onDismissStart?: () => void; height?: number; embedded?: boolean; edgeToEdge?: boolean; horizontalContent?: boolean; contentSized?: boolean; dragFromHandleOnly?: boolean; closeFromHandle?: boolean; label: string; testID?: string; footer?: React.ReactNode; surfaceStyle?: Omit<ViewStyle, 'backgroundColor'>; surfaceVariant?: SheetSurfaceVariant; maxSurfaceWidth?: number; bottomInset?: number; animateOnMount?: boolean }>;
const FooterContext = createContext<React.ReactNode>(null);
// Stable component identity keeps the footer mounted when ticket/RSVP data changes.
function SheetFooter(props: BottomSheetFooterProps) {
  return <BottomSheetFooter {...props}>{useContext(FooterContext)}</BottomSheetFooter>;
}

/** Shared surface, grabber, drag-to-dismiss and 90% event height as the web sheets. */
export function AppSheet({ open, onRequestClose, embedded = false, ...props }: Props) {
  if (!open) return null;
  let content = <SheetContent {...props} />;
  // Android modals have a separate touch root.
  if (__DEV__ && !embedded && Platform.OS === 'android') {
    const { AndroidSurface } = require('../dev/TouchSurface') as typeof import('../dev/TouchSurface');
    content = <AndroidSurface style={{ flex: 1 }}>{content}</AndroidSurface>;
  }
  // A modal does not add a browser/navigation history entry. Native horizontal
  // Back stays a navigation gesture belonging to Search and Checkout.
  return embedded ? content : <Modal visible transparent animationType="none" statusBarTranslucent onRequestClose={() => {
    if (props.dismissible !== false) (onRequestClose ?? props.onClose)();
  }}>
    <GestureHandlerRootView style={props.maxSurfaceWidth ? s.fullRoot : s.root}>{content}</GestureHandlerRootView>
  </Modal>;
}
function SheetContent({ onPresented, onDismissStart, closing, dismissible = true, height = 0.9, onClose, edgeToEdge, horizontalContent, contentSized, dragFromHandleOnly = false, closeFromHandle = true, label, testID, footer, children, surfaceStyle, surfaceVariant = 'profile', maxSurfaceWidth, bottomInset = 0, animateOnMount = true }: Omit<Props, 'open'>) {
  const ref = useRef<BottomSheet>(null), viewport = useWindowDimensions(), safe = useSafeAreaInsets();
  const backgroundColor = surfaceVariant === 'event-details' ? colors.bg : colors.profilePanel;
  const surface = useMemo(() => ({ ...surfaceStyle, backgroundColor }), [surfaceStyle, backgroundColor]);
  useEffect(() => { if (closing) ref.current?.forceClose(); }, [closing]);
  const points = useMemo(() => [Math.max(180, Math.min(viewport.height - safe.top - bottomInset - 8, viewport.height * height))], [height, viewport.height, safe.top, bottomInset]);
  // Keep Gorhom's original spring trajectory/velocity. Reanimated's default
  // energy threshold waits for subpixel settling, leaving the invisible Modal
  // blocking taps. Finish that tail earlier through the normal onClose callback,
  // without timers or changing Android's existing timing animation.
  const animationConfigs = useMemo(() => Platform.OS === 'android' ? ANIMATION_CONFIGS : { ...ANIMATION_CONFIGS, energyThreshold: 1e-5 }, []);
  // Gorhom handles mount and snap-point changes. A second imperative snap here
  // can restart the opening animation after the user has already grabbed it.
  const backdrop = useCallback((props: BottomSheetBackdropProps) => <BottomSheetBackdrop {...props} opacity={0.7} appearsOnIndex={0} disappearsOnIndex={-1} pressBehavior={dismissible ? "close" : "none"} />, [dismissible]);
  return <FooterContext.Provider value={footer}><SheetScrollProvider><View style={maxSurfaceWidth ? s.fullRoot : s.root} accessibilityViewIsModal={maxSurfaceWidth ? true : undefined} testID={testID}>
    {/* Measured short surfaces exclude Gorhom's over-drag padding, which can
        lift a shrinking reversed body above its footer on web. */}
    <BottomSheet ref={ref} index={0} snapPoints={points} bottomInset={bottomInset} animateOnMount={animateOnMount} animationConfigs={animationConfigs} enableDynamicSizing={false} enablePanDownToClose={dismissible}
      detached={contentSized} enableOverDrag={!contentSized}
      gestureEventsHandlersHook={sheetGestureHandlersHook}
      activeOffsetY={horizontalContent ? [-12, 12] : undefined}
      failOffsetX={horizontalContent ? [-18, 18] : undefined}
      footerComponent={footer && !contentSized ? SheetFooter : undefined}
      enableContentPanningGesture={!dragFromHandleOnly} keyboardBehavior="interactive" keyboardBlurBehavior="restore" enableBlurKeyboardOnGesture
      android_keyboardInputMode="adjustResize" onClose={onClose}
      onAnimate={(_from, to) => { if (to === -1) onDismissStart?.(); }}
      onChange={index => { if (closing && index >= 0) ref.current?.forceClose(); else if (index >= 0) onPresented?.(); }}
      backdropComponent={backdrop}
      style={maxSurfaceWidth ? bottomInset > 0
        ? { marginHorizontal: Math.max(0, (viewport.width - maxSurfaceWidth) / 2) }
        : { width: '100%', maxWidth: maxSurfaceWidth, alignSelf: 'center' } : undefined}
      backgroundStyle={[s.surface, surface]} handleComponent={null}>
      {/* The native viewport needs its own bound. Flex alone can inherit an
          oversized animated ancestor: UIKit then thinks long content fits and
          rubber-bands every drag back to zero. Exclude Gorhom's overdrag padding. */}
      <SheetGestureBoundary viewportHeight={points[0]!} surfaceStyle={surface}>
        <View style={[s.body, !edgeToEdge && { marginTop: drawerDesign.handleAreaHeight }]}>{children}</View>
        {/* Short task sheets move their footer with their bounded surface.
            Gorhom's sticky footer intentionally cancels the sheet's travel,
            which leaves checkout actions behind during a downward dismiss. */}
        {contentSized&&footer?<View testID="sheet-attached-footer" style={{flexShrink:0}}>{footer}</View>:null}
        <SheetHandleOverlay label={label} dismissible={dismissible} closeFromHandle={closeFromHandle} backgroundColor={backgroundColor} onClose={() => ref.current?.close()} />
      </SheetGestureBoundary>
    </BottomSheet>
  </View></SheetScrollProvider></FooterContext.Provider>;
}
function SheetGestureBoundary({ children, viewportHeight, surfaceStyle }: React.PropsWithChildren<{ viewportHeight: number; surfaceStyle?: ViewStyle }>) {
  const { animatedAnimationState, animatedContentGestureState, animatedHandleGestureState, animatedLayoutState, animatedKeyboardState, stopAnimation, animateToPosition } = useBottomSheetInternal();
  const pausedTarget = useSharedValue<{ position: number; source: ANIMATION_SOURCE } | null>(null);
  const resumeFrame = useRef<number | null>(null);
  const surface = useRef<ViewInstance>(null);
  useSheetScrollSurface(surface);
  const nativeViewportStyle = useAnimatedStyle(() => {
    if (Platform.OS === 'web') return {};
    const { containerHeight } = animatedLayoutState.get();
    const keyboard = animatedKeyboardState.get();
    const keyboardHeight = keyboard.status === KEYBOARD_STATUS.SHOWN ? Math.max(0, keyboard.heightWithinContainer) : 0;
    // Our single interactive snap keeps its height until the keyboard leaves
    // less room. On Android adjustResize, Gorhom reports keyboardHeight=0 and
    // the container itself shrinks, so the keyboard is not subtracted twice.
    const availableHeight = Math.max(0, (containerHeight > 0 ? containerHeight : viewportHeight) - keyboardHeight);
    const height = Math.min(viewportHeight, availableHeight);
    // Same resize animation as Gorhom's content. Bound the native viewport
    // independently of intrinsic content, allowing shorter parents to shrink it.
    return {
      flex: 0,
      flexShrink: 1,
      height: Platform.OS === 'android'
        ? withTiming(height, ANIMATION_CONFIGS as WithTimingConfig)
        : withSpring(height, ANIMATION_CONFIGS as WithSpringConfig),
    };
  }, Platform.OS === 'web' ? [viewportHeight, animatedLayoutState, animatedKeyboardState] : undefined);
  // The library normally cancels its spring only after Pan activates. On web
  // that requires 15px of movement, so an opening or returning sheet can escape
  // a held finger. Preserve the animation source when a stationary grab resumes.
  const pause = useCallback(() => {
    'worklet';
    const animation = animatedAnimationState.get();
    if (pausedTarget.get() !== null || animation.status !== ANIMATION_STATUS.RUNNING || animation.nextPosition === undefined || animation.nextIndex === undefined || animation.nextIndex < 0) return;
    pausedTarget.set({ position: animation.nextPosition, source: animation.source });
    stopAnimation();
  }, [animatedAnimationState, pausedTarget, stopAnimation]);
  useAnimatedReaction(() => {
    const content = animatedContentGestureState.get(), handle = animatedHandleGestureState.get();
    return content === State.BEGAN || content === State.ACTIVE || handle === State.BEGAN || handle === State.ACTIVE;
  }, claimed => {
    if (claimed) pausedTarget.set(null);
  }, Platform.OS === 'web' ? [animatedContentGestureState, animatedHandleGestureState, pausedTarget] : undefined);
  const resume = useCallback(() => {
    'worklet';
    const target = pausedTarget.get();
    pausedTarget.set(null);
    if (target === null || animatedAnimationState.get().status !== ANIMATION_STATUS.STOPPED) return;
    animateToPosition(target.position, target.source, 0);
  }, [animatedAnimationState, animateToPosition, pausedTarget]);
  const touch = useCallback(() => {
    if (resumeFrame.current !== null) cancelAnimationFrame(resumeFrame.current);
    resumeFrame.current = null;
    // Only DOM pointer listeners call this. Native scrolling must let Gorhom
    // reach its expanded snap: stopping short leaves its ScrollView locked.
    pause();
  }, [pause]);
  const release = useCallback(() => {
    if (resumeFrame.current !== null) cancelAnimationFrame(resumeFrame.current);
    // Let Pan's finalization or a handle press select its destination first.
    resumeFrame.current = requestAnimationFrame(() => { resumeFrame.current = null; resume(); });
  }, [resume]);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    // RN Web does not forward onClickCapture. A native DOM capture listener
    // prevents its child Pressable from treating a completed drag as a click.
    const element = surface.current as unknown as HTMLElement;
    if (!element) return;
    let origin: { x: number; y: number; id: number } | null = null;
    let moved = false, clearFrame: number | null = null;
    const down = (event: PointerEvent) => {
      if (event.button !== 0 || !event.isPrimary) return;
      if (clearFrame !== null) cancelAnimationFrame(clearFrame);
      origin = { x: event.clientX, y: event.clientY, id: event.pointerId };
      moved = false;
      touch();
    };
    const move = (event: PointerEvent) => {
      if (origin && event.pointerId === origin.id && Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > 10) moved = true;
    };
    const up = () => {
      origin = null;
      release();
      if (clearFrame !== null) cancelAnimationFrame(clearFrame);
      clearFrame = requestAnimationFrame(() => { clearFrame = null; moved = false; });
    };
    const click = (event: MouseEvent) => {
      if (!moved) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      moved = false;
    };
    element.addEventListener('pointerdown', down, true);
    element.addEventListener('click', click, true);
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
    window.addEventListener('blur', up);
    return () => {
      element.removeEventListener('pointerdown', down, true);
      element.removeEventListener('click', click, true);
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
      window.removeEventListener('blur', up);
      if (clearFrame !== null) cancelAnimationFrame(clearFrame);
    };
  }, [touch, release]);
  useEffect(() => () => { if (resumeFrame.current !== null) cancelAnimationFrame(resumeFrame.current); }, []);
  if (Platform.OS === 'web') return <View ref={surface} testID="sheet-content-viewport" collapsable={false} style={[s.content, surfaceStyle]}>
    {children}
  </View>;
  return <Animated.View ref={surface} testID="sheet-content-viewport" collapsable={false} style={[s.content, surfaceStyle, nativeViewportStyle]}>
    {children}
  </Animated.View>;
}
function SheetHandleOverlay({ label, onClose, dismissible, closeFromHandle, backgroundColor }: { label: string; onClose: () => void; dismissible: boolean; closeFromHandle: boolean; backgroundColor: string }) {
  // Use the library's handle recognizer so the grabber remains draggable even
  // when the content below it has scrolled, without reserving a black header.
  const { handlePanGestureHandler: handler } = useBottomSheetGestureHandlers();
  const shadeColors = useMemo(() => drawerShadeColors(backgroundColor), [backgroundColor]);
  const pan = useMemo(() => Gesture.Pan().shouldCancelWhenOutside(false).runOnJS(false)
    .onStart(handler.handleOnStart).onChange(handler.handleOnChange)
    .onEnd(handler.handleOnEnd).onFinalize(handler.handleOnFinalize), [handler]);
  return <View pointerEvents="box-none" style={s.overlay}>
    <LinearGradient pointerEvents="none" colors={shadeColors} locations={drawerDesign.shadeLocations} style={s.shade} />
    <GestureDetector gesture={pan}>
      <Animated.View style={s.handle}>
        {closeFromHandle ? <Pressable testID="sheet-handle" accessibilityRole="button" accessibilityLabel={label} disabled={!dismissible}
          onPress={onClose} style={s.grabArea}>
          <View testID="sheet-pill" style={s.capsule} />
        </Pressable> : <View testID="sheet-handle" style={s.grabArea}><View testID="sheet-pill" style={s.capsule}/></View>}
      </Animated.View>
    </GestureDetector>
  </View>;
}
const s = StyleSheet.create({
  fullRoot: { flex: 1, width: '100%' },
  root: { flex: 1, width: '100%', maxWidth: Platform.OS === 'web' ? 600 : undefined, alignSelf: 'center' },
  surface: { borderTopLeftRadius: 32, borderTopRightRadius: 32 },
  content: { flex: 1, minHeight: 0, borderTopLeftRadius: 32, borderTopRightRadius: 32, overflow: 'hidden' },
  body: { flex: 1, minHeight: 0 },
  overlay: { position: 'absolute', top: 0, left: 0, right: 0, height: drawerDesign.shadeHeight, zIndex: 30 },
  shade: { position: 'absolute', top: 0, left: 0, right: 0, height: drawerDesign.shadeHeight },
  handle: { height: drawerDesign.handleAreaHeight },
  grabArea: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  capsule: { width: drawerDesign.pillWidth, height: drawerDesign.pillHeight, borderRadius: 99, backgroundColor: drawerDesign.pillColor, boxShadow: '0 1px 3px rgba(0,0,0,0.1), 0 1px 2px -1px rgba(0,0,0,0.1)' },
});
