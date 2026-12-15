import { MobileEventNav } from "./MobileEventNav";
import { FlowInventory, type InventoryNavigation } from "./FlowInventory";
import { PlaceMeter } from "./FlowMetrics";
import { useStudioDesktop } from "./useStudioDesktop";
import { useRailLock } from "./StudioRail";
import { DesktopCloakroom } from "./DesktopCloakroom";
import { DeskOperation } from "./DeskOperation";
import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { usePreventRemove } from "@react-navigation/native";
import { LinearGradient } from "expo-linear-gradient";
import {
  ArrowUpRight,
  ChevronRight,
  History,
  ScanLine,
  Shirt,
  SlidersHorizontal,
  Tag,
} from "lucide-react-native";
import { newWardrobeZone, wardrobeInitialView } from "@packages/app-core/wardrobe/setup";
import { occupiedPlaces, wardrobeAvailability } from "@packages/app-core/wardrobe/flow";
import { itemsText, wardrobeError } from "@packages/app-core/wardrobe/model";
import { WardrobeScreen, type WardrobeDeskProps } from "../wardrobe/WardrobeScreen";
import { StudioBackBoundary, useStudioBack } from "../dashboard/StudioBack";
import { Loading, Feedback } from "../ui/common";
import { DeskSetup } from "./DeskSetup";
import { Text } from "../ui/Text";
import { studioPageHeading, flowColors as c, useFlowLayout } from "./flowTheme";
import { FlowBack, RoundControl, useFlowText } from "./FlowControls";
import { StationCover } from "./StationCover";

type Props = { id: string; exit: () => void; initialSetup?: boolean; staff?: boolean; dock?: React.ReactNode; team?: () => void };
export function FlowDesk(props: Props) {
  const [navigation, change] = useState<InventoryNavigation>({});
  const [zoneId, chooseZone] = useState("");
  const [locked, setLocked] = useState(false);
  const [editingZone, setEditingZone] = useState(false);
  const back = useStudioBack(true, () => {
    if (!locked) props.exit();
  });
  usePreventRemove(locked, () => {});
  const desktop = useStudioDesktop();
  useRailLock(desktop && (locked || editingZone));
  return (
    <StudioBackBoundary enabled {...back}>
      <View style={{ flex: 1, backgroundColor: c.bg }}>
        <WardrobeScreen
          key={props.id}
          embedded
          initialEventId={props.id}
          initialSetup={props.initialSetup}
          onExit={props.exit}
          onWorkspaceBusyChange={setLocked}
          renderDesk={(args) => <DeskHome {...props} {...args} locked={locked} onEditingZone={setEditingZone} navigation={navigation} change={change}
            zoneId={zoneId} chooseZone={chooseZone} />}
        />
      </View>
    </StudioBackBoundary>
  );
}

function DeskHome(
  props: Props &
    WardrobeDeskProps & { locked: boolean; onEditingZone(value: boolean): void; navigation: InventoryNavigation; change(value: InventoryNavigation): void;
      zoneId: string; chooseZone(id: string): void },
) {
  const { id, exit, staff, start, state, store, event } = props;
  const redesigned=useStudioDesktop();
  const { zoneId, chooseZone } = props;
  const [job, choose] = useState<"receive" | "pickup">();
  const { t, language } = useFlowText();
  const [initialZone] = useState(() => ({ ...newWardrobeZone("A"), name: t("coatRoom") }));
  const [draft, edit] = useState(initialZone);
  const { top, inset, pad, wide, desktop, width } = useFlowLayout();
  const data = state.overview?.eventId === id ? state.overview : undefined;
  const view = data && wardrobeInitialView(data);
  // The initial zone draft only lives in memory. Guard the rail, but keep Back available.
  const editing = view === "setup" && (draft.capacity !== initialZone.capacity || draft.name !== initialZone.name ||
    draft.prefix !== initialZone.prefix || draft.kind !== initialZone.kind);
  const { onEditingZone } = props;
  React.useLayoutEffect(() => {
    if (!editing) return;
    onEditingZone(true);
    return () => onEditingZone(false);
  }, [editing, onEditingZone]);
  const zones = data?.zones ?? [],
    totals = occupiedPlaces(zones);
  const availability = wardrobeAvailability(zones, language === "ro");
  const deposits = data?.deposits.filter((item) => item.status === "stored").slice(0, desktop ? 4 : 3) ?? [];
  const available = !!data && !state.busy && !state.syncError;
  const segments = Math.min(25, totals.capacity);
  const geo = zones.length === 1 ? zones[0]?.name : t("wardrobe");
  const reload = () => void store.refresh(true);
  const empty = state.catalogLoaded && !state.loading && !state.events.some((item) => item.id === id);
  // Numbered slots are reliable only if the response covers every occupied slot.
  const single = zones.length === 1 ? zones[0] : undefined;
  const occupied = new Set(
    data?.deposits
      .filter((item) => item.status === "stored" || item.status === "reserved")
      .map((item) => item.number),
  );
  const grid =
    wide &&
    single &&
    single.capacity <= 48 &&
    single.prefix.length <= 3 &&
    !state.cursor &&
    !state.search &&
    single.occupied === occupied.size;
  const summary = (
    <View style={{ gap: 20 }}>
      <View style={[s.row, { justifyContent: "space-between", flexWrap: "wrap" }]}>
        <Text style={s.heading}>{geo}</Text>
        <Text style={[s.text, { color: availability.color }]}>{availability.label}</Text>
      </View>
      <View style={s.row}>
        <Text style={[s.heading, { fontSize: 32 }]}>{totals.occupied}</Text>
        <Text style={s.note}>
          / {totals.capacity} {t("used")}
        </Text>
        {data?.storedItems != null && (
          <Text style={[s.note, { marginLeft: "auto" }]}>
            {data.storedItems} {t("items")}
          </Text>
        )}
      </View>
      {grid && single ? (
        <View style={{ gap: 6 }}>
          {Array.from({ length: Math.ceil(single.capacity / 6) }, (_, row) => (
            <View key={row} style={{ flexDirection: "row", gap: 6 }}>
              {Array.from({ length: 6 }, (_, col) => {
                const index = row * 6 + col + 1;
                const number = single.prefix + String(index).padStart(3, "0");
                return index <= single.capacity ? (
                  <View
                    key={number}
                    style={{
                      flex: 1,
                      borderRadius: 12,
                      paddingVertical: 10,
                      alignItems: "center",
                      backgroundColor:
                        state.selected?.number === number
                          ? c.pink
                          : occupied.has(number)
                            ? "#323239"
                            : "#202025",
                    }}
                  >
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      style={[s.text, { fontSize: 13, color: occupied.has(number) ? c.ink : c.muted }]}
                    >
                      {number}
                    </Text>
                  </View>
                ) : (
                  <View key={index} style={{ flex: 1 }} />
                );
              })}
            </View>
          ))}
        </View>
      ) : (
        <PlaceMeter large={wide} count={segments} filled={Math.round(segments * totals.fraction)} />
      )}
    </View>
  );
  const actions = (
    <View style={{ gap: 14, flexDirection: wide || staff ? "column" : "row", flex: wide ? 1.38 : undefined }}>
      {(["receive", "pickup"] as const).map((task) => {
        const drop = task === "receive",
          Icon = drop ? ScanLine : Tag,
          locked = !available || (drop && (!data?.accepting || !availability.free));
        const colors = drop ? (["#ff315d", "#dc003f"] as const) : (["#303036", "#19191E"] as const);
        return (
          <Pressable
            key={task}
            accessibilityRole="button"
            testID={"flow-desk-" + task}
            disabled={locked}
            style={({ pressed }) => [
              { flex: wide || !staff ? 1 : undefined, opacity: locked ? 0.48 : pressed ? 0.82 : 1 },
            ]}
            onPress={() => choose(task)}
          >
            <LinearGradient
              style={[
                s.tile,
                {
                  padding: wide ? 32 : 17,
                  minHeight: wide ? 224 : staff ? 104 : 182,
                  flexDirection: staff ? "row" : "column",
                  alignItems: staff ? "center" : "stretch",
                },
              ]}
              colors={staff && drop ? ["#F6F6F8", "#F6F6F8"] : colors}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
            >
              <View style={[s.row, { justifyContent: "space-between", alignItems: "flex-start" }]}>
                <View style={{ borderRadius: 16, backgroundColor: "#ffffff27", padding: 11 }}>
                  <Icon size={wide ? 32 : 24} color={staff && drop ? c.bg : c.ink} />
                </View>
                {!staff && <ArrowUpRight size={22} color={c.ink} />}
              </View>
              <View style={{ gap: 7, flexShrink: 1 }}>
                <Text
                  style={[
                    s.heading,
                    { fontSize: wide ? (desktop ? 47 : 38) : 22, color: staff && drop ? c.bg : c.ink },
                  ]}
                >
                  {t(drop ? "drop" : "pickup")}
                </Text>
                <Text style={[s.text, { color: staff && drop ? c.bg : c.ink }]}>
                  {t(drop ? "scanGuest" : "findItems")}
                </Text>
              </View>
              {staff && <ChevronRight color={drop ? c.bg : c.ink} size={19} />}
            </LinearGradient>
          </Pressable>
        );
      })}
    </View>
  );
  if (!job && data && (props.navigation.view || view === "archive"))
    return (
      <FlowInventory
        {...props}
        initial={data}
        exit={() => {
          if (view === "archive") exit();
          else props.change({ search: props.navigation.search });
        }}
      />
    );
  const list = (view: "stored" | "history") => props.change({ ...props.navigation, view });
  const inventory = (
    <View style={{ gap: 14 }}>
      <View style={[s.row, { justifyContent: "space-between" }]}>
        <Text style={s.heading}>{t("inventory")}</Text>
        {!job && (
          <Pressable
            accessibilityRole="button"
            testID="flow-desk-list"
            onPress={() => list("stored")}
            style={s.row}
          >
            <Text style={[s.text, { color: c.pink }]}>{t("all")}</Text>
          </Pressable>
        )}
      </View>
      {deposits.length ? (
        deposits.map((item) => (
          <Pressable
            key={item.id}
            accessibilityRole="button"
            disabled={!!job || !available}
            onPress={() => start("stored", item)}
            style={[s.row, s.line, { minHeight: 70, paddingVertical: 8 }]}
          >
            <View style={{ borderRadius: 14, backgroundColor: "#2D2D34", padding: 12 }}>
              <Text style={s.text}>{item.number}</Text>
            </View>
            <View style={{ flex: 1, gap: 5 }}>
              <Text style={s.text} numberOfLines={1}>
                {item.customerName}
              </Text>
              <Text style={s.note}>{itemsText(item.remaining, language === "ro")}</Text>
            </View>
            <Text style={s.note}>
              {new Date(item.storedAt ?? item.createdAt).toLocaleTimeString("en-GB", {
                hour: "2-digit",
                minute: "2-digit",
                timeZone: "Europe/Bucharest",
              })}
            </Text>
            {!job && <ChevronRight color={c.muted} size={17} />}
          </Pressable>
        ))
      ) : (
        <Text style={s.note}>{t("emptyDesk")}</Text>
      )}
      {!job && (
        <Pressable
          accessibilityRole="button"
          style={s.row}
          testID="flow-desk-log"
          onPress={() => list("history")}
        >
          <History size={19} color={c.muted} />
          <Text style={s.note}>{t("deskLog")}</Text>
        </Pressable>
      )}
    </View>
  );
  const zone=zones.find(z=>z.id===zoneId)??zones[0];
  const title = t(view === "setup" ? "addZone" : "wardrobe");
  return (
    <View style={{ flex: 1, paddingTop: top, paddingHorizontal: pad }} testID="flow-desk">
      {data && (redesigned || (!staff && data.canManage)) && zone && !job && view==="operations" ? <>
        {!staff && data.canManage && <MobileEventNav page="wardrobe" disabled={state.busy || props.locked} />}
        {!!state.syncError&&<Feedback title={wardrobeError(state.syncError, language==="ro")} retry={reload}/>}
        <DesktopCloakroom data={data} zone={zone} chooseZone={chooseZone} exit={exit} available={available}
          list={list} start={start} operation={choose}/>
      </> : job && (!redesigned || !!state.eventId) ? (
        <DeskOperation
          key={job}
          {...props}
          mode={job}
          initialZone={redesigned || (!staff && data?.canManage) ? zone?.id : undefined}
          exit={() => {
            choose(undefined);
            if (state.search || state.cursor) void store.change({ search: "" });
          }}
          side={redesigned ? null :
            <View style={{ gap: 22 }}>
              {summary}
              {inventory}
            </View>
          }
        />
      ) : (
        <>
          {!staff && data?.canManage && view === "operations" && <MobileEventNav page="wardrobe" disabled={state.busy || props.locked} />}
          <View style={[studioPageHeading, view === "setup" && { width: "100%", maxWidth: 1080, alignSelf: "center" }]}>
            {(!redesigned || staff || view === "setup") && <FlowBack onPress={exit} />}
            <View style={{ flex: 1, gap: 3 }}>
              <Text accessibilityRole="header" style={[s.heading, { fontSize: wide ? 31 : 24 }]}>
                {title}
              </Text>
              <Text numberOfLines={1} style={s.note}>{event?.title}</Text>
            </View>
            {data?.canManage && view === "operations" && (
              <RoundControl
                icon={SlidersHorizontal}
                label={t("zoneDetails")}
                onPress={() => start("setup")}
              />
            )}
          </View>
          {!!state.syncError && (
            <Feedback title={wardrobeError(state.syncError, language === "ro")} retry={reload} />
          )}
          {!data ? (
            state.error || empty ? (
              <Feedback
                title={state.error ? wardrobeError(state.error, language === "ro") : t("emptyDesk")}
                retry={reload}
              />
            ) : (
              <Loading />
            )
          ) : view === "setup" ? (
            <DeskSetup {...props} zone={draft} edit={edit} />
          ) : view === "not-ready" ? (
            <View
              style={{
                flex: 1,
                gap: 24,
                paddingBottom: inset,
                justifyContent: "center",
                alignItems: "center",
              }}
            >
              <LinearGradient
                colors={["#1C191C", "#401325"]}
                style={[
                  s.panel,
                  { height: 220, width: "100%", alignItems: "center", justifyContent: "center" },
                ]}
              >
                <View
                  style={{
                    padding: 26,
                    backgroundColor: c.pink,
                    borderRadius: 20,
                    transform: [{ rotate: "-10deg" }],
                  }}
                >
                  <Shirt color={c.ink} size={34} />
                </View>
              </LinearGradient>
              <Text style={s.heading}>{t("needsZone")}</Text>
              <Text style={s.note}>{t("askZone")}</Text>
              <Pressable accessibilityRole="button" onPress={reload} style={s.button}>
                <Text style={s.text}>{t("retry")}</Text>
              </Pressable>
            </View>
          ) : (
            <ScrollView
              contentContainerStyle={{
                flexGrow: 1,
                paddingBottom: inset + 6,
                gap: 24,
                flexDirection: wide ? "row" : "column",
              }}
            >
              {staff && wide && event && (
                <View style={{ flex: 1 }}>
                  <StationCover event={{ ...event, locationName: event.location }} />
                </View>
              )}
              {!staff && actions}
              <View style={wide ? [s.panel, { flex: 1, gap: 30, padding: 22 }] : { gap: 26 }}>
                {summary}
                {staff ? actions : inventory}
                {staff && (
                  <Pressable
                    style={s.button}
                    accessibilityRole="button"
                    testID="flow-desk-list"
                    onPress={() => list("stored")}
                  >
                    <Text style={s.text}>{t("inventoryAccess")}</Text>
                  </Pressable>
                )}
              </View>
            </ScrollView>
          )}
        </>
      )}
    </View>
  );
}
const s = StyleSheet.create({
  panel: { backgroundColor: c.panel, padding: 18, borderRadius: 24, borderCurve: "continuous" },
  tile: {
    borderRadius: 28,
    borderCurve: "continuous",
    overflow: "hidden",
    justifyContent: "space-between",
    gap: 14,
    flexGrow: 1,
  },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44 },
  heading: { fontWeight: "700", fontSize: 19, letterSpacing: -0.6, color: c.ink, flexShrink: 1 },
  line: { borderColor: c.line, borderTopWidth: 1 },
  text: { color: c.ink, fontWeight: "500", fontSize: 15, flexShrink: 1 },
  note: { color: c.muted, fontSize: 14, lineHeight: 20, flexShrink: 1 },
  button: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    minHeight: 51,
    borderRadius: 44,
    paddingHorizontal: 18,
    backgroundColor: "#28282F",
  },
});
