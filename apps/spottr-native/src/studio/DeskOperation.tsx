import React, { useEffect, useRef, useState } from "react";
import { StudioSearch } from "./StudioFilters";
import { Keyboard, Text as Display, Linking, Pressable, StyleSheet, View } from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import { randomUUID } from "expo-crypto";
import { LinearGradient } from "expo-linear-gradient";
import { Check, CheckCheck, Clock3, Minus, Plus, ScanLine, Search, Shirt } from "lucide-react-native";
import {
  readProfileQR,
  emptyItems,
  itemKeys,
  itemsText,
  pickupActive,
  totalItems,
  wardrobeError,
  type Items,
  type Deposit,
} from "@packages/app-core/wardrobe/model";
import { availableZones, changeItemCount, deskStatus } from "@packages/app-core/wardrobe/flow";
import { useStudioBackStep } from "../dashboard/StudioBack";
import type { WardrobeDeskProps } from "../wardrobe/WardrobeScreen";
import { ScannerFrame } from "../scanner/ScannerGateDialogs";
import { Text } from "../ui/Text";
import { Feedback } from "../ui/common";
import { FormInput } from "../ui/FormInput";
import { FormScrollView } from "../ui/KeyboardForms";
import { usePreferences } from "../usePreferences";
import { flowColors as c, useFlowLayout } from "./flowTheme";
import { FlowBack, useFlowText } from "./FlowControls";

type Props = WardrobeDeskProps & { mode: "receive" | "pickup"; exit: () => void; side: React.ReactNode };
const oneCoat = () => ({ ...emptyItems(), coat: 1 });
function PlaceLabel({
  row,
  items,
  reserved,
  waiting,
}: {
  row: Deposit;
  items: Items;
  reserved?: boolean;
  waiting?: boolean;
}) {
  const { t, language } = useFlowText();
  const { wide, width } = useFlowLayout();
  const color = wide ? "#111115" : c.bg;
  // RN Web ignores adjustsFontSizeToFit. Budget extra width for an eight-letter prefix.
  const size = Math.min(
    wide ? 102 : 78,
    (wide ? width * 0.37 : width - 78) / Math.max(row.number.length * 0.74, 1),
  );
  return (
    <LinearGradient
      style={s.label}
      colors={reserved ? ["#FF456D", "#DB003D"] : ["#28282F", "#19191E"]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 0 }}
    >
      <Text
        style={{
          color: c.ink,
          letterSpacing: 1.6,
          fontSize: 12,
          fontWeight: "700",
          textAlign: "center",
          paddingHorizontal: 16,
        }}
      >
        {t(
          reserved
            ? "reservedLabel"
            : waiting
              ? row.pickupApproved
                ? "handoverItems"
                : "pickupPending"
              : "confirmedLabel",
        ).toLocaleUpperCase()}
      </Text>
      <Display
        testID="flow-slot"
        adjustsFontSizeToFit
        numberOfLines={1}
        style={{
          fontFamily: "Anton",
          fontSize: size,
          lineHeight: Math.ceil(size * 1.35),
          color: c.ink,
          maxWidth: "94%",
          textAlign: "center",
        }}
      >
        {row.number}
      </Display>
      <View style={[s.row, { height: 20, alignSelf: "stretch", gap: 0 }]}>
        <View style={[s.cut, { marginLeft: -10, backgroundColor: color }]} />
        <View style={{ flex: 1, borderTopWidth: 1, borderStyle: "dashed", borderColor: "#ffffff55" }} />
        <View style={[s.cut, { marginRight: -10, backgroundColor: color }]} />
      </View>
      <Text style={[s.text, { textAlign: "center", paddingHorizontal: 18 }]}>
        {row.zoneName} · {itemsText(items, language === "ro")}
      </Text>
    </LinearGradient>
  );
}
function Quantities({ items, update, max }: { items: Items; update: (v: Items) => void; max?: Items }) {
  const { copy } = usePreferences("copy");
  return (
    <View style={{ gap: 6 }}>
      {itemKeys
        .filter((k) => !max || max[k] > 0)
        .map((k) => {
          const label = copy("wardrobe.items." + k, { count: items[k] });
          const spinner = (delta: -1 | 1) => {
            const Icon = delta === 1 ? Plus : Minus;
            const disabled =
              delta === 1 ? items[k] >= (max?.[k] ?? 20) || totalItems(items) >= 20 : items[k] <= 0;
            return (
              <Pressable
                testID={"flow-" + k + (delta === 1 ? "-plus" : "-minus")}
                accessibilityLabel={(delta === 1 ? "+ " : "− ") + label}
                accessibilityRole="button"
                disabled={disabled}
                onPress={() => update(changeItemCount(items, k, delta, max))}
                style={[s.circle, { opacity: disabled ? 0.38 : 1 }]}
              >
                <Icon size={18} color={c.ink} />
              </Pressable>
            );
          };
          return (
            <View key={k} style={s.row}>
              <Text style={[s.text, { flex: 1 }]}>{label}</Text>
              {spinner(-1)}
              <Text style={s.text}>{items[k]}</Text>
              {spinner(1)}
            </View>
          );
        })}
    </View>
  );
}

export function DeskOperation({ mode, state, store, exit, side, active }: Props) {
  const { t, language } = useFlowText(),
    ro = language === "ro";
  const { wide, inset, width, height } = useFlowLayout();
  const [permission, request] = useCameraPermissions();
  const [cameraError, setCameraError] = useState(false),
    [manual, setManual] = useState(false),
    [editing, edit] = useState(false);
  const [code, setCode] = useState(""),
    [query, search] = useState(""),
    [error, fail] = useState("");
  const [zoneId, zone] = useState(""),
    [items, setItems] = useState(oneCoat);
  const [lookup, found] = useState<Deposit[]>();
  const [scanProfile, scan] = useState(false);
  const [saved, complete] = useState(false);
  const [selectedPickup, pick] = useState<Items>();
  const [requestId, requested] = useState<string>();
  const [time, tick] = useState(Date.now);
  const lastProfile = useRef("");
  const latch = useRef(false);
  const d = state.selected,
    o = state.overview;
  const drop = mode === "receive",
    handed = state.handover;
  useEffect(() => {
    pick(undefined);
  }, [d?.id, d?.remaining.coat, d?.remaining.bag, d?.remaining.backpack]);
  const { locked, expired, countdown } = deskStatus(d, o, time);
  const waiting = d && pickupActive(d, time);
  const pickup = waiting && d.pickupItems && totalItems(d.pickupItems) > 0 ? d.pickupItems : undefined;
  const blocked = state.busy || !!state.syncError || !active || !o;
  const zones = availableZones(items, o?.zones ?? []);
  const selected = zones.find((z) => z.id === zoneId) ?? (zones.length === 1 ? zones[0] : undefined);
  const picking = !drop && !scanProfile;
  const read = !d && !handed && !picking;
  const camera =
    active &&
    read &&
    !manual &&
    !editing &&
    !error &&
    !cameraError &&
    !!permission?.granted &&
    !blocked &&
    (!drop || (!!selected && !!o?.accepting));
  const frame = Math.min(298, width * 0.65, height * 0.32);
  const finish = () => {
    store.select(undefined);
    lastProfile.current = "";
    exit();
  };
  const back = () => {
    if (state.busy || latch.current) return;
    if (manual) {
      Keyboard.dismiss();
      setManual(false);
      setCode("");
      fail("");
      return;
    }
    if (editing) {
      edit(false);
      return;
    }
    if (!drop && scanProfile) {
      scan(false);
      return;
    }
    if (locked || waiting) return;
    if (!drop && d) {
      store.select(undefined);
      pick(undefined);
      requested(undefined);
      return;
    }
    finish();
  };
  useStudioBackStep(back);
  useEffect(() => {
    if (!active) return;
    if (!countdown || expired) {
      tick(Date.now());
      return;
    }
    tick(Date.now());
    const handle = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(handle);
  }, [!!countdown, expired, active, d?.id, d?.pickupId]);
  useEffect(() => {
    if (waiting && d?.pickupId) requested(d.pickupId);
  }, [d?.pickupId, waiting]);
  useEffect(() => {
    if (!active) {
      setCode("");
      lastProfile.current = "";
    }
  }, [active]);
  useEffect(() => {
    if (!picking || !active || d || handed || lookup || query.trim() === state.search) return;
    const debounce = setTimeout(() => void store.change({ search: query.trim() }), 260);
    return () => clearTimeout(debounce);
  }, [query, state.search, picking, active, d, handed, lookup, store]);
  const act = async (value: string, additional = false) => {
    if (blocked || latch.current || (d && !additional)) return;
    const customer = readProfileQR(value.trim());
    if (!customer) {
      fail(t("invalidProfile"));
      return;
    }
    const credential = "glow://friend/" + customer;
    if (drop && (!selected || !o?.accepting)) return;
    latch.current = true;
    fail("");
    Keyboard.dismiss();
    try {
      if (drop) {
        lastProfile.current = credential;
        await store.reserve(credential, selected!.id, items, additional, randomUUID);
      } else {
        const result = await store.command({ action: "lookup", code: credential });
        if (!result) return;
        const rows = (result.deposits ?? []).filter((row) => row.status === "stored");
        found(rows);
        scan(false);
        if (rows.length === 1) store.select(rows[0]);
      }
      setCode("");
      setManual(false);
    } finally {
      latch.current = false;
    }
  };
  const handler = useRef<((value: string) => void) | undefined>(undefined);
  handler.current = camera && !state.error ? (value) => void act(value) : undefined;
  const reset = () => {
    if (locked || waiting || state.busy) return;
    lastProfile.current = "";
    store.select(undefined);
    setCode("");
    complete(false);
    edit(false);
    setItems(oneCoat());
    zone("");
    pick(undefined);
    requested(undefined);
    found(undefined);
    search("");
    scan(false);
    fail("");
    if (state.search || state.cursor) void store.change({ search: "" });
  };
  const command = async (action: "store" | "cancel" | "request-pickup" | "cancel-pickup" | "return") => {
    if (!d || blocked || latch.current) return;
    if (action === "return" && (!pickup || !d.pickupApproved || !pickupActive(d))) return;
    latch.current = true;
    try {
      const result = await store.command({
        action,
        depositId: d.id,
        revision: d.revision,
        ...(action === "request-pickup" ? { items: selectedPickup ?? d.remaining } : {}),
        ...(action === "cancel-pickup" || action === "return" ? { pickupId: d.pickupId ?? undefined } : {}),
      });
      if (!result) return;
      if (action === "store" && result.deposit?.status === "stored") complete(true);
      if (action === "cancel") {
        store.select(undefined);
        lastProfile.current = "";
        setItems(oneCoat());
        zone("");
        complete(false);
      }
      if (action === "cancel-pickup") requested(undefined);
    } finally {
      latch.current = false;
    }
  };
  const button = (key: string, press: () => void, secondary = false, disabled = false) => (
    <Pressable
      testID={"flow-op-" + key}
      accessibilityRole="button"
      disabled={blocked || disabled}
      onPress={press}
      style={({ pressed }) => [
        s.button,
        key === "nextPickup" && { flexDirection: "row", alignItems: "center", gap: 8 },
        {
          flexGrow: wide && locked ? 1 : 0,
          backgroundColor: secondary ? "#27272D" : c.pink,
          opacity: blocked || disabled ? 0.4 : pressed ? 0.8 : 1,
        },
      ]}
    >
      {key === "nextPickup" && <Search size={18} color={c.ink} />}
      <Text style={[s.text, { textAlign: "center" }]}>{t(key)}</Text>
    </Pressable>
  );
  const rows = lookup ?? o?.deposits.filter((row) => row.status === "stored") ?? [];
  const listing = picking && !handed && !d;
  const stackedNumber = (handed?.deposit.number.length ?? 0) > 6;
  const receiptSpace = wide ? 0 : Math.min(80, Math.max(0, (height - 640) * 0.4));
  const latest = !query && !lookup && !state.cursor && !state.search;
  const [expanded, expand] = useState(false);
  const visible = latest && !expanded ? rows.slice(0, 3) : rows;
  function success(key: string, detail?: string) {
    const returned = key === "returnedOK";
    const size = returned ? 96 : 65;
    return (
      <View style={{ alignItems: "center", gap: returned ? 22 : 14 }}>
        <View
          style={[
            s.circle,
            { backgroundColor: "#102922", width: size, height: size, borderRadius: size / 2 },
          ]}
        >
          {returned ? <CheckCheck size={46} color={c.green} /> : <Check size={32} color={c.green} />}
        </View>
        <View style={{ alignSelf: "stretch", gap: 10 }}>
          <Text accessibilityRole="header" style={[s.heading, returned && { fontSize: 26 }]}>
            {t(key)}
          </Text>
          {!!detail && <Text style={[s.note, { textAlign: "center" }]}>{detail}</Text>}
        </View>
      </View>
    );
  }
  return (
    <>
      <View style={s.row}>
        <FlowBack onPress={back} />
        <View style={{ flex: 1, gap: 3 }}>
          {(!drop || wide || d || handed) && (
            <Text style={[s.heading, { textAlign: "left" }]}>{t(drop ? "drop" : "pickup")}</Text>
          )}
          <Text style={s.note}>{o?.title}</Text>
        </View>
      </View>
      <FormScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{
          flexGrow: 1,
          paddingTop: 18,
          paddingBottom: inset,
          flexDirection: wide ? "row" : "column",
          gap: 22,
        }}
      >
        <View
          testID={"flow-op-" + mode}
          style={[
            s.work,
            wide
              ? { flex: 1.33, padding: 26, backgroundColor: "#111115", borderRadius: 26 }
              : { flexGrow: 1 },
            listing && { justifyContent: "flex-start", gap: 12 },
            !!handed && { justifyContent: "flex-start", gap: 24, paddingBottom: wide ? 26 : receiptSpace },
          ]}
        >
          {(!!state.error || !!state.syncError || !!error) && (
            <View style={{ gap: 8 }}>
              <Text accessibilityLiveRegion="polite" style={s.note}>
                {error || wardrobeError(state.error ?? state.syncError, ro)}
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  fail("");
                  void store.refresh(true);
                }}
                style={s.button}
              >
                <Text style={s.text}>{t("retry")}</Text>
              </Pressable>
            </View>
          )}
          {handed ? (
            <>
              <View
                style={{
                  flexGrow: 1,
                  justifyContent: "center",
                  gap: height >= 760 ? 60 : 40,
                  paddingBottom: receiptSpace,
                }}
              >
                {success(
                  "returnedOK",
                  [handed.deposit.customerName, itemsText(handed.items, ro)].filter(Boolean).join(" · "),
                )}
                <View
                  style={[s.row, s.card, stackedNumber && { flexDirection: "column", alignItems: "stretch" }]}
                >
                  <Display
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    style={{
                      flex: stackedNumber ? undefined : 1,
                      fontSize: stackedNumber ? 25 : 34,
                      color: c.ink,
                      fontFamily: "Anton",
                    }}
                  >
                    {handed.deposit.number}
                  </Display>
                  <View
                    accessibilityLiveRegion="polite"
                    style={{ alignItems: stackedNumber ? "flex-start" : "flex-end", flexShrink: 1, gap: 4 }}
                  >
                    <Text style={[s.note, { color: c.green }]}>
                      {t(totalItems(handed.deposit.remaining) > 0 ? "partial" : "placeFreed")}
                    </Text>
                    {totalItems(handed.deposit.remaining) > 0 && (
                      <Text testID="flow-remaining-items" style={s.text}>
                        {itemsText(handed.deposit.remaining, ro)}
                      </Text>
                    )}
                  </View>
                </View>
              </View>
              {button("nextPickup", reset)}
            </>
          ) : d ? (
            <>
              {drop && saved ? (
                success("storedOK")
              ) : (
                <View style={s.row}>
                  <Text style={[s.text, { flex: 1 }]}>{d.customerName}</Text>
                  {countdown && !expired && (
                    <>
                      <Clock3 size={18} color={c.muted} />
                      <Text style={s.note}>{t(drop ? "reservedTime" : "expires", { time: countdown })}</Text>
                    </>
                  )}
                </View>
              )}
              {!drop && waiting && (
                <View style={{ gap: 14, alignItems: "center" }}>
                  <View
                    style={[
                      s.circle,
                      { width: 74, height: 74, backgroundColor: d.pickupApproved ? "#102922" : "#2A211B" },
                    ]}
                  >
                    {d.pickupApproved ? (
                      <Check color={c.green} size={38} />
                    ) : (
                      <Clock3 color="#FFC46A" size={38} />
                    )}
                  </View>
                  <Text style={s.heading}>{t(d.pickupApproved ? "approved" : "awaitPickup")}</Text>
                </View>
              )}
              {waiting && !pickup ? (
                <Feedback title={t("pickupMissing")} retry={() => void store.refresh(true)} />
              ) : (
                <PlaceLabel row={d} items={pickup ?? d.remaining} reserved={locked} waiting={waiting} />
              )}
              {drop ? (
                locked ? (
                  <>
                    <Text style={[s.text, { textAlign: "center", fontSize: 18 }]}>
                      {t("storeHint", { code: d.number })}
                    </Text>
                    <View
                      style={[
                        s.actions,
                        !wide && {
                          flexDirection: "column-reverse",
                          flexWrap: "nowrap",
                          alignItems: "stretch",
                        },
                      ]}
                    >
                      {button("storeCancel", () => void command("cancel"), true)}
                      {button("storeConfirm", () => void command("store"))}
                    </View>
                  </>
                ) : (
                  <>
                    {d.status !== "stored" ? (
                      <Text style={s.note}>{t("expiredReservation")}</Text>
                    ) : (
                      !saved && (
                        <>
                          <Text style={s.note}>{t("alreadyStored")}</Text>
                          {lastProfile.current && selected
                            ? button("additional", () => void act(lastProfile.current, true), true)
                            : null}
                        </>
                      )
                    )}
                    {button("nextCustomer", reset)}
                  </>
                )
              ) : d.status !== "stored" ? (
                <>{button("nextPickup", reset)}</>
              ) : waiting ? (
                <>
                  {!d.pickupApproved && <Text style={s.note}>{t("approveHint")}</Text>}
                  {button("stopPickup", () => void command("cancel-pickup"), true)}
                  {d.pickupApproved && button("handOver", () => void command("return"), false, !pickup)}
                </>
              ) : (
                <>
                  {(requestId || expired) && <Text style={s.note}>{t("closedPickup")}</Text>}
                  <Text style={s.text}>{t("readyPickup")}</Text>
                  <Quantities items={selectedPickup ?? d.remaining} max={d.remaining} update={pick} />
                  {button(
                    "requestPickup",
                    () => void command("request-pickup"),
                    false,
                    !totalItems(selectedPickup ?? d.remaining),
                  )}
                </>
              )}
            </>
          ) : read ? (
            <>
              <View style={{ gap: 8 }}>
                {!wide && <Text style={s.heading}>{t(drop ? "drop" : "pickup")}</Text>}
                <Text style={[s.text, { textAlign: "center", color: c.muted }]}>{t("guestQR")}</Text>
              </View>
              {!manual &&
                !editing &&
                (camera ? (
                  <View
                    style={{
                      height: frame + 20,
                      width: frame + 20,
                      alignSelf: "center",
                      justifyContent: "center",
                      alignItems: "center",
                      overflow: "hidden",
                      borderRadius: 24,
                    }}
                  >
                    <CameraView
                      testID="flow-desk-camera"
                      style={StyleSheet.absoluteFill}
                      facing="back"
                      barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
                      onMountError={() => setCameraError(true)}
                      onBarcodeScanned={(e) => handler.current?.(e.data)}
                    />
                    <View style={{ height: frame, width: frame }} pointerEvents="none">
                      <ScannerFrame active={camera} />
                    </View>
                  </View>
                ) : !permission?.granted || cameraError ? (
                  !permission?.granted && permission?.canAskAgain === false ? (
                    button("settings", () => void Linking.openSettings().catch(() => fail(t("noCamera"))))
                  ) : (
                    button(cameraError ? "retry" : "permission", () => {
                      setCameraError(false);
                      void request().catch(() => setCameraError(true));
                    })
                  )
                ) : null)}
              {drop && (
                <>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ expanded: editing }}
                    testID="flow-items"
                    style={[s.row, s.card]}
                    onPress={() => edit(!editing)}
                  >
                    <Shirt size={19} color={c.ink} />
                    <Text style={[s.text, { flex: 1 }]}>{itemsText(items, ro)}</Text>
                    <Text style={[s.text, { color: c.pink }]}>{t(editing ? "goBack" : "changeItems")}</Text>
                  </Pressable>
                  {!editing && <Text style={[s.note, { textAlign: "center" }]}>{t("autoReserve")}</Text>}
                  {editing && <Quantities items={items} update={setItems} />}
                  {!selected && <Text style={s.note}>{t(zones.length ? "pickZone" : "fullZone")}</Text>}
                  {zones.length > 1 && (
                    <View style={s.actions}>
                      {zones.map((z) => (
                        <Pressable
                          key={z.id}
                          accessibilityRole="radio"
                          accessibilityState={{ selected: z.id === zoneId }}
                          onPress={() => zone(z.id)}
                          style={[s.button, { backgroundColor: z.id === zoneId ? c.pink : c.panel }]}
                        >
                          <Text style={s.text}>{z.name}</Text>
                        </Pressable>
                      ))}
                    </View>
                  )}
                </>
              )}
              {manual ? (
                <>
                  <FormInput
                    autoFocus
                    testID="flow-profile-code"
                    placeholder={t("manualProfile")}
                    accessibilityLabel={t("manualProfile")}
                    value={code}
                    onChangeText={setCode}
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete="off"
                    maxLength={256}
                    returnKeyType="done"
                    onSubmitEditing={Keyboard.dismiss}
                  />
                  {button("verify", () => void act(code), false, !code.trim() || (drop && !selected))}
                </>
              ) : (
                button(
                  "manualProfile",
                  () => {
                    setManual(true);
                    edit(false);
                  },
                  true,
                )
              )}
            </>
          ) : (
            <>
              <View style={s.row}>
                <StudioSearch
                  query={query}
                  placeholder={t("customerQuery")}
                  onQueryChange={(v) => {
                    found(undefined);
                    search(v);
                  }}
                />
              </View>
              <View>{button("scanGuest", () => scan(true), true)}</View>
              <View style={[s.row, { marginTop: 20, minHeight: 44 }]}>
                <Text style={[s.text, { flex: 1, fontSize: 19 }]}>
                  {t(latest && !expanded ? "recentStorage" : "inventory")}
                </Text>
                {visible.length < rows.length && (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => expand(true)}
                    style={{ justifyContent: "center", minHeight: 44 }}
                  >
                    <Text style={[s.text, { color: c.pink }]}>{t("all")}</Text>
                  </Pressable>
                )}
              </View>
              {visible.map((item) => (
                <Pressable
                  testID={"flow-retrieve-" + item.number}
                  key={item.id}
                  accessibilityRole="button"
                  disabled={blocked}
                  onPress={() => store.select(item)}
                  style={[
                    s.row,
                    { minHeight: 70, borderBottomWidth: 1, borderColor: c.line, paddingBottom: 8 },
                  ]}
                >
                  <View style={{ padding: 13, borderRadius: 14, backgroundColor: "#28282F" }}>
                    <Text style={s.text}>{item.number}</Text>
                  </View>
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text style={s.text}>{item.customerName}</Text>
                    <Text style={s.note}>{itemsText(item.remaining, ro)}</Text>
                  </View>
                  <Text style={s.note}>
                    {new Date(item.storedAt ?? item.createdAt).toLocaleTimeString("en-GB", {
                      hour: "2-digit",
                      minute: "2-digit",
                      timeZone: "Europe/Bucharest",
                    })}
                  </Text>
                </Pressable>
              ))}
              {!rows.length && !state.loading && <Text style={s.note}>{t("matchNone")}</Text>}
              {!lookup && visible.length === rows.length && o?.nextCursor
                ? button("moreItems", () => void store.change({ cursor: o.nextCursor }), true)
                : null}
              {!!rows.length && <Text style={[s.note, { marginTop: 20 }]}>{t("findPickup")}</Text>}
            </>
          )}
        </View>
        {wide && <View style={[s.card, { flex: 1, gap: 22, padding: 23 }]}>{side}</View>}
      </FormScrollView>
    </>
  );
}
const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  actions: { flexDirection: "row", gap: 10, flexWrap: "wrap" },
  card: { backgroundColor: c.panel, borderRadius: 22, borderCurve: "continuous", padding: 16 },
  circle: {
    height: 44,
    width: 44,
    borderRadius: 38,
    backgroundColor: "#24242A",
    alignItems: "center",
    justifyContent: "center",
  },
  cut: { height: 20, width: 20, borderRadius: 10 },
  label: {
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 26,
    borderCurve: "continuous",
    paddingVertical: 23,
    gap: 7,
    overflow: "hidden",
  },
  work: { gap: 18, justifyContent: "space-evenly" },
  text: { fontSize: 16, fontWeight: "600", color: c.ink, flexShrink: 1 },
  note: { fontSize: 14, lineHeight: 20, color: c.muted, flexShrink: 1 },
  heading: { fontSize: 24, letterSpacing: -0.7, fontWeight: "700", color: c.ink, textAlign: "center" },
  button: {
    minHeight: 50,
    minWidth: 112,
    flexShrink: 0,
    borderRadius: 42,
    backgroundColor: "#26262D",
    padding: 14,
    justifyContent: "center",
    alignItems: "center",
  },
});
