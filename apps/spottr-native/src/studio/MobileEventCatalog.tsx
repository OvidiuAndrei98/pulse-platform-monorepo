import React, { useRef, useState, type ReactNode } from "react";
import { FlatList, Platform, ScrollView, StyleSheet, View, type ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, {
  runOnJS, useAnimatedReaction, useAnimatedStyle, useDerivedValue, useSharedValue,
  type DerivedValue, type SharedValue,
} from "react-native-reanimated";
import { BlurTargetView } from "expo-blur";
import { eventHeaderFrame } from "@packages/app-core/studio/eventHeader";
import type { StudioEventsTab } from "@packages/app-core/studio/filters";
import type { DashboardEvent } from "../dashboard/data";
import { useNavbarScroll } from "../navigation/useNavbarScroll";
import { supportsLiquidGlass } from "../ui/GlassSurface";
import { useReducedMotionPreference } from "../ui/useReducedMotionPreference";
import { useReducedTransparencyPreference } from "../ui/useReducedTransparencyPreference";
import { EventSegments } from "./EventSegments";
import { EventHeaderBackdrop } from "./EventHeaderBackdrop";
import { useCollapsibleHeader } from "./useCollapsibleHeader";
import { studioScrollProps, useFlowLayout } from "./flowTheme";

type Pane = {
  value: StudioEventsTab;
  rows: DashboardEvent[];
  revision: number;
  hasQuery: boolean;
  filters: object;
};
type Motion = DerivedValue<ReturnType<typeof eventHeaderFrame>>;
type CatalogProps = {
  active: boolean;
  searching: boolean;
  tab: StudioEventsTab;
  tabs: { value: StudioEventsTab; label: string }[];
  panes: Pane[];
  select(tab: StudioEventsTab): void;
  title(motion: Motion): ReactNode;
  chips: React.ReactElement | null;
  empty: React.ReactElement;
  row(item: DashboardEvent, index: number, rows: DashboardEvent[], tab: StudioEventsTab): React.ReactElement;
  more(): void;
};

const rowHeight = 44;
const controlsTop = rowHeight + 17;
const fallback: ViewStyle = { backgroundColor: "#121418bd" };

export function MobileEventCatalog(props: CatalogProps) {
  const { top, pad, bottom } = useFlowLayout();
  const safe = useSafeAreaInsets();
  const [controls, measure] = useState({ y: controlsTop, height: rowHeight });
  const travel = Math.max(1, top + controls.y - (safe.top + 10));
  const backdropHeight = top + controls.y + controls.height + 20;
  const closed = useSharedValue(0);
  const y = useSharedValue(0);
  const navbar = useNavbarScroll(props.active);
  const reduced = useReducedMotionPreference();
  const reduceTransparency = useReducedTransparencyPreference();
  const matte = Platform.OS === "ios" && reduceTransparency;
  const target = useRef<React.ComponentRef<typeof BlurTargetView>>(null);
  const material = !supportsLiquidGlass && !matte ? fallback : undefined;
  const motion = useDerivedValue(() => eventHeaderFrame(closed.value, y.value, controls.height, reduced));
  const shift = useAnimatedStyle(() => ({ transform: [{ translateY: -closed.value * travel }] }));
  const veil = useAnimatedStyle(() => ({
    opacity: motion.value.blurOpacity,
    transform: [{ scaleY: 1 - closed.value * travel / backdropHeight }],
  }));
  return <View style={s.page} testID="flow-events">
    <BlurTargetView ref={target} style={s.fill}>
      {props.panes.map(pane => <EventList key={pane.value} pane={pane} visible={pane.value === props.tab}
        {...{ closed, y, travel, reduced, pad, bottom, navbar }} contentTop={top + controls.y + controls.height + 18}
        controlHeight={controls.height} catalog={props} />)}
    </BlurTargetView>
    <EventHeaderBackdrop target={target} matte={matte} style={[s.overlay, s.veil, { height: backdropHeight }, veil]} />
    <View pointerEvents="box-none" style={[s.overlay, { paddingBottom: 14 }]}>
      <View testID="flow-events-header" pointerEvents="box-none" style={{ marginTop: top, paddingHorizontal: pad }}>
        <TitleRow motion={motion}>{props.title(motion)}</TitleRow>
        <Animated.View pointerEvents="box-none" style={[s.controls, shift]} onLayout={({ nativeEvent: { layout } }) => {
          if (layout.height > 0 && (controls.y !== layout.y || controls.height !== layout.height)) {
            measure({ y: layout.y, height: layout.height });
          }
        }}>
          <View style={s.fill}>
            <EventSegments id="studio-event-tabs" value={props.tab} onChange={props.select} material={material}
              options={props.tabs.map(option => ({ ...option, testID: "studio-tab-" + option.value }))}/>
          </View>
        </Animated.View>
      </View>
    </View>
  </View>;
}

function TitleRow({ motion, children }: { motion: Motion; children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  // Only the visibility boundary crosses to React. It never invalidates the poster list.
  useAnimatedReaction(() => motion.value.buttonOpacity === 0, (next, was) => {
    if (next !== was) runOnJS(setCollapsed)(next);
  });
  return <View aria-hidden={collapsed} pointerEvents={collapsed ? "none" : "box-none"}
    importantForAccessibility={collapsed ? "no-hide-descendants" : "auto"} style={collapsed && s.hidden}>
    {children}
  </View>;
}

// Keep one virtualized scroll node per visited tab. Only the visible list drives the shared header.
function EventList({ pane, visible, closed, y, travel, controlHeight, reduced, pad, contentTop, bottom, navbar, catalog }: {
  pane: Pane; visible: boolean; closed: SharedValue<number>;
  y: SharedValue<number>; travel: number; controlHeight: number; reduced: boolean;
  pad: number; contentTop: number; bottom: number; navbar: ReturnType<typeof useNavbarScroll>; catalog: CatalogProps;
}) {
  const active = catalog.active && visible;
  const list = useRef<FlatList<DashboardEvent>>(null);
  const onScroll = useCollapsibleHeader(list, {
    active, closed, y, travel, controlHeight, reduced, searching: catalog.searching, revision: pane.revision,
    hasQuery: pane.hasQuery, filters: pane.filters,
  });
  return <View style={[StyleSheet.absoluteFill, !visible && s.inactive]} aria-hidden={!visible}
    importantForAccessibility={visible ? "auto" : "no-hide-descendants"} pointerEvents={visible ? "auto" : "none"}>
    <Animated.FlatList<DashboardEvent> {...studioScrollProps} {...(active && navbar)} onScroll={onScroll} ref={list} data={pane.rows}
      // Reanimated owns the UI-thread listener. Preserve FlatList's JS
      // bookkeeping and the existing iOS dock listener on the same scroll view.
      renderScrollComponent={Platform.OS === "ios" && active ? props =>
        <ScrollView {...props} onScroll={event => { props.onScroll?.(event); navbar.onScroll(event); }} /> : undefined}
      testID={visible ? "flow-events-list" : undefined} scrollsToTop={active}
      initialNumToRender={12} windowSize={7} keyExtractor={item => item.id}
      showsVerticalScrollIndicator={false} keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled"
      onEndReached={active ? catalog.more : undefined} onEndReachedThreshold={0.4}
      contentContainerStyle={{ flexGrow: pane.rows.length ? 0 : 1,
        paddingTop: contentTop, paddingHorizontal: pad, paddingBottom: bottom }}
      ListHeaderComponent={visible ? catalog.chips ?? undefined : undefined}
      ListEmptyComponent={visible ? catalog.empty : undefined}
      renderItem={({ item, index }) => <View style={index ? s.separated : undefined}>
        {catalog.row(item, index, pane.rows, pane.value)}
      </View>} />
  </View>;
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: "#09090B" },
  fill: { flex: 1 },
  inactive: { display: "none" },
  separated: { paddingTop: 15 },
  overlay: { position: "absolute", top: 0, left: 0, right: 0 },
  controls: { flexDirection: "row", alignItems: "center", marginTop: 17 },
  veil: { transformOrigin: "center top" },
  hidden: Platform.OS === "web" ? { visibility: "hidden" } as ViewStyle : {},
});
