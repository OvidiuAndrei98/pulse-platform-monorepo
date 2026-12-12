import React, { useEffect, useRef, useState } from "react";
import { Keyboard, Pressable, StyleSheet, View, type ViewInstance } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { usePreventRemove } from "@react-navigation/native";
import {
  ChevronRight,
  Copy,
  House,
  ScanLine,
  Settings2,
  Share2,
  Shirt,
  SlidersHorizontal,
  UserPlus,
  UsersRound,
  Wallet,
} from "lucide-react-native";
import * as Clipboard from "expo-clipboard";
import type { Overview, Command } from "@packages/app-core/wardrobe/model";
import type { StudioFilterValues } from "@packages/app-core/studio/filters";
import { dashboardEventCapabilities } from "@packages/app-core/events/dashboardEvents";
import { formatToDatetimeLocal } from "@packages/app-core/events/dateTimeValues";
import { accountApi, useAuth } from "../auth/AuthProvider";
import type { DashboardEvent } from "../dashboard/data";
import { DateTimeField } from "../dashboard/DateTimeField";
import { StudioBackBoundary, useStudioBack } from "../dashboard/StudioBack";
import { scannerApi } from "../scanner/runtime";
import { FormInput } from "../ui/FormInput";
import { FormScrollView } from "../ui/KeyboardForms";
import { Feedback, Loading } from "../ui/common";
import { AppModal } from "../ui/AppModal";
import { Text } from "../ui/Text";
import { flowColors as c, useFlowLayout } from "./flowTheme";
import { FlowBack, useFlowText } from "./FlowControls";
import { StudioFilterTabs, StudioFilterButton } from "./StudioFilters";
import { StudioFilterPanel } from "./StudioFilterPanel";
import { StationCover } from "./StationCover";

type Props = {
  event: DashboardEvent;
  active: boolean;
  exit: () => void;
  dock: React.ReactNode;
  open: (page: "event" | "manage" | "social") => void;
};
type Member = { role: "entry" | "desk"; name: string; id: string; subtitle: string };
type Removal = { role: Member["role"] | "link"; id: string; name: string };

export function FlowTeam({ event, active, exit, dock, open }: Props) {
  const { t, language } = useFlowText();
  const { wide, top, pad, inset, bottom } = useFlowLayout();
  const { user, controller } = useAuth("account"),
    token = controller.getToken();
  const owner =
    user?.id === event.organizerId && !!token && (user.role === "organizer" || user.role === "admin");
  const [page, show] = useState<"team" | "link" | "member">("team");
  const [role, assign] = useState<"entry" | "desk">("entry"),
    [lead, supervise] = useState(false);
  const [email, setEmail] = useState(""),
    [label, setLabel] = useState("");
  const [start, from] = useState(formatToDatetimeLocal(event.startTime)),
    [end, until] = useState(formatToDatetimeLocal(event.endTime));
  const [preview, setPreview] = useState(false),
    [link, setLink] = useState(""),
    [copied, mark] = useState(false);
  const [removal, remove] = useState<Removal>(),
    [error, fail] = useState(false),
    [busy, lock] = useState(false);
  const [filters, filter] = useState<StudioFilterValues>({}),
    [panel, setPanel] = useState(false);
  const anchor = useRef<ViewInstance>(null),
    pending = useRef(false),
    mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const id = event.id,
    path = "/wardrobe/events/" + id;
  const read = owner && active;
  const entry = useQuery({
    queryKey: ["scanner-staff", id, user?.id],
    enabled: read && !event.externalTicketUrl,
    retry: false,
    queryFn: () => scannerApi.staff(id, token!),
  });
  const desk = useQuery({
    queryKey: ["studio-desk-staff", id, user?.id],
    enabled: read,
    retry: false,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      const data = await accountApi<Overview>(path + "?includeAudit=false", { token, signal });
      if (data.eventId !== id || !data.canManage) throw new Error("WARDROBE_MANAGEMENT_UNAVAILABLE");
      return data.staff ?? [];
    },
  });
  const links = useQuery({
    queryKey: ["scanner-accesses", id, user?.id],
    enabled: read && page === "link",
    retry: false,
    queryFn: () => scannerApi.accesses(id, token!),
  });
  const external = !!event.externalTicketUrl;
  const canEntry = !external && entry.isSuccess,
    canDesk = desk.isSuccess;
  const editable =
    dashboardEventCapabilities(event, Date.now()).editable &&
    ["published", "scheduled"].includes(event.status);
  const rows: Member[] = [
    ...(canEntry
      ? entry.data.map((p) => ({
          id: p.id,
          name: p.username || p.email,
          role: "entry" as const,
          subtitle: t("gateCamera"),
        }))
      : []),
    ...(canDesk
      ? desk.data.map((p) => ({
          id: p.id,
          name: p.name,
          role: "desk" as const,
          subtitle: t(p.role === "operator" ? "deskRole" : "deskLead"),
        }))
      : []),
  ];
  const choices = [
    ...(!external ? [{ value: "entry" as const, label: t("entryRole") }] : []),
    { value: "desk" as const, label: t("wardrobe") },
  ];
  const go = (next: typeof page) => {
    setPanel(false);
    show(next);
    fail(false);
    setLink("");
    mark(false);
    setPreview(false);
    setLabel("");
    setEmail("");
    assign(canEntry ? "entry" : "desk");
    supervise(false);
  };
  const back = useStudioBack(true, () => {
    if (pending.current) return;
    if (panel) return setPanel(false);
    if (removal) return remove(undefined);
    if (preview && !link) return setPreview(false);
    if (page !== "team") return go("team");
    exit();
  });
  usePreventRemove(busy, () => {});
  const act = async (operation: () => Promise<unknown>, done?: () => void) => {
    if (pending.current || !owner || !active || controller.getToken() !== token) return;
    pending.current = true;
    lock(true);
    fail(false);
    Keyboard.dismiss();
    try {
      await operation();
      if (mounted.current && controller.getToken() === token) done?.();
    } catch {
      if (mounted.current) fail(true);
    } finally {
      pending.current = false;
      if (mounted.current) lock(false);
    }
  };
  const wardrobe = (body: Command) => accountApi(path + "/commands", { method: "POST", body, token });
  const refresh = async (kind: Removal["role"]) => {
    if (kind === "desk") await desk.refetch();
    if (kind === "entry") await entry.refetch();
    if (kind === "link") await links.refetch();
  };
  const erase = (row: Removal) =>
    act(
      async () => {
        if (row.role === "link") await scannerApi.revokeAccess(id, row.id, token!);
        else if (row.role === "entry") await scannerApi.removeStaff(id, row.id, token!);
        else await wardrobe({ action: "remove-staff", userId: row.id });
        await refresh(row.role);
      },
      () => {
        remove(undefined);
        if (row.role === "link") {
          setLink("");
          mark(false);
          setLabel("");
        }
      },
    );
  const add = () =>
    act(
      async () => {
        if (role === "entry") await scannerApi.addStaff(id, email.trim(), token!);
        else await wardrobe({ action: "staff", email: email.trim(), role: lead ? "supervisor" : "operator" });
        await refresh(role);
      },
      () => {
        filter({});
        go("team");
      },
    );
  const asDate = (date: string, original: string) =>
    date === formatToDatetimeLocal(original) ? original : date;
  const a = asDate(start, event.startTime),
    b = asDate(end, event.endTime);
  const validTime =
    Date.parse(a) >= Date.parse(event.startTime) &&
    Date.parse(a) < Date.parse(b) &&
    Date.parse(b) <= Date.parse(event.endTime) &&
    Date.parse(b) > Date.now();
  const make = () =>
    act(async () => {
      const result = await scannerApi.createAccess(
        {
          id,
          title: event.title,
          startTime: event.startTime,
          endTime: event.endTime,
          locationName: event.locationName ?? "",
          status: event.status,
          canManage: canEntry,
        },
        label.trim(),
        a,
        b,
        token!,
      );
      if (!result.url) throw new Error("LINK_MISSING");
      if (mounted.current && controller.getToken() === token) {
        setLink(result.url);
        setPreview(false);
      }
      await links.refetch();
    });
  const stamp = (date: string) =>
    new Date(date).toLocaleString(language === "ro" ? "ro-RO" : "en-GB", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  const button = (key: string, run: () => void, disabled = false, secondary = false) => (
    <Pressable
      testID={"flow-team-" + key}
      accessibilityRole="button"
      disabled={busy || disabled}
      onPress={run}
      style={({ pressed }) => [
        s.button,
        {
          opacity: busy || disabled ? 0.44 : pressed ? 0.83 : 1,
          backgroundColor: secondary ? "#29292F" : c.pink,
        },
      ]}
    >
      {key === "addTeammate" ? (
        <UserPlus color={c.ink} size={19} />
      ) : key === "gateCopy" ? (
        <Copy color={c.ink} size={19} />
      ) : null}
      <Text style={s.text}>{t(key)}</Text>
    </Pressable>
  );
  const retry = (
    <Feedback
      title={t("loadError")}
      retry={() => {
        if (!external) void entry.refetch();
        void desk.refetch();
        if (page === "link") void links.refetch();
      }}
    />
  );
  const team = (
    <>
      {choices
        .filter((x) => !filters.role || filters.role === x.value)
        .map((choice) => {
          const gate = choice.value === "entry",
            query = gate ? entry : desk;
          const people = rows.filter((m) => m.role === choice.value);
          return (
            <View key={choice.value}>
              <View style={[s.row, { minHeight: 50 }]}>
                <Text style={[s.sub, { flex: 1 }]}>{choice.label}</Text>
                {gate && canEntry && (
                  <Pressable
                    accessibilityRole="button"
                    testID="flow-gate-link"
                    style={s.tap}
                    onPress={() => go("link")}
                  >
                    <Text style={[s.text, { color: c.pink }]}>{t("gateLink")}</Text>
                  </Pressable>
                )}
              </View>
              {query.isPending ? (
                <Loading />
              ) : query.isError ? (
                retry
              ) : !people.length ? (
                <Text style={s.note}>{t("unassigned")}</Text>
              ) : (
                people.map((m) => (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={m.name + " · " + m.subtitle + " · " + t("memberRemove")}
                    key={m.id}
                    testID={"flow-person-" + m.role}
                    onPress={() => {
                      fail(false);
                      remove(m);
                    }}
                    style={[s.row, s.line]}
                  >
                    <View style={s.avatar}>
                      <Text style={s.text}>{m.name.slice(0, 1).toLocaleUpperCase()}</Text>
                    </View>
                    <View style={{ flex: 1, gap: 5 }}>
                      <Text style={s.text}>{m.name}</Text>
                      <Text style={s.note}>{m.subtitle}</Text>
                    </View>
                    <Text accessibilityLabel={t("teamUnknown")} style={s.note}>
                      —
                    </Text>
                    <ChevronRight size={17} color={c.muted} />
                  </Pressable>
                ))
              )}
            </View>
          );
        })}
    </>
  );
  const member = (
    <>
      <StudioFilterTabs<"entry" | "desk">
        value={role}
        options={choices.filter((v) => (v.value === "entry" ? canEntry : canDesk))}
        onChange={assign}
      />
      <FormInput
        testID="flow-member-email"
        accessibilityLabel={t("memberEmail")}
        placeholder={t("memberEmail")}
        value={email}
        onChangeText={setEmail}
        autoCorrect={false}
        autoCapitalize="none"
        maxLength={254}
        keyboardType="email-address"
        returnKeyType="done"
        onSubmitEditing={Keyboard.dismiss}
      />
      {role === "desk" && (
        <>
          <StudioFilterTabs
            value={lead ? "lead" : "operator"}
            options={[
              { value: "operator", label: t("deskRole") },
              { value: "lead", label: t("deskLead") },
            ]}
            onChange={(value) => supervise(value === "lead")}
          />
          <Text style={s.note}>{t("roleHint")}</Text>
        </>
      )}
      <Text style={s.note}>{t("teamRoleOnly")}</Text>
    </>
  );
  const temporary = (
    <>
      {link ? (
        <>
          <Text style={s.sub}>{label}</Text>
          <Text style={s.note}>
            {stamp(a)} – {stamp(b)}
          </Text>
          <Text style={s.note}>{t("gateOnce")}</Text>
          {button(
            copied ? "gateCopied" : "gateCopy",
            () =>
              void act(
                async () => {
                  if (!(await Clipboard.setStringAsync(link))) throw new Error("COPY_FAILED");
                },
                () => mark(true),
              ),
          )}
        </>
      ) : !editable ? null : preview ? (
        <View style={s.card}>
          <ScanLine size={30} color={c.green} />
          <Text style={s.sub}>{t("gateCamera")}</Text>
          <Text style={s.text}>
            {event.title} · {label}
          </Text>
          <Text style={s.note}>
            {stamp(a)} – {stamp(b)}
          </Text>
        </View>
      ) : (
        <>
          <View style={{ gap: 10 }}>
            <Text style={s.note}>{t("gateLabel")}</Text>
            <FormInput
              testID="flow-gate-name"
              accessibilityLabel={t("gateLabel")}
              placeholder={t("gateLabel")}
              value={label}
              onChangeText={setLabel}
              maxLength={100}
              returnKeyType="done"
              onSubmitEditing={Keyboard.dismiss}
            />
          </View>
          <View style={{ flexDirection: "row", gap: 12, flexWrap: "wrap" }}>
            <View style={{ minWidth: 144, flex: 1 }}>
              <DateTimeField label={t("gateFrom")} variant="scanner" value={start} onChange={from} />
            </View>
            <View style={{ minWidth: 144, flex: 1 }}>
              <DateTimeField label={t("gateUntil")} variant="scanner" value={end} onChange={until} />
            </View>
          </View>
          {!validTime && <Text style={s.note}>{t("gateTimeError")}</Text>}
        </>
      )}
      {!!editable && (
        <View style={{ gap: 14 }}>
          <Text style={s.sub}>{t("gateSummary")}</Text>
          <View style={[s.card, { gap: 0, paddingVertical: 0 }]}>
            {(
              [
                ["gateCamera", ScanLine],
                ["gateFinance", Wallet],
                ["wardrobe", Shirt],
              ] as const
            ).map(([key, Icon], i) => (
              <View
                key={key}
                style={[s.row, { minHeight: 54 }, i > 0 && { borderTopColor: c.line, borderTopWidth: 1 }]}
              >
                <Icon size={18} color={i ? c.muted : c.green} />
                <Text style={[s.text, { flex: 1, fontSize: 14 }]}>{t(key)}</Text>
                <Text style={s.note}>{t(i ? "gateDeny" : "gateAllow")}</Text>
              </View>
            ))}
          </View>
          <Text style={s.note}>{t("gateHint")}</Text>
        </View>
      )}
      {links.isError
        ? retry
        : !preview &&
          links.data?.map((item) => (
            <Pressable
              accessibilityRole="button"
              disabled={!!item.revokedAt || Date.parse(item.endsAt) <= Date.now()}
              key={item.id}
              testID="flow-access"
              style={[s.row, s.line]}
              onPress={() => {
                fail(false);
                remove({ role: "link", name: item.label, id: item.id });
              }}
            >
              <View style={{ flex: 1, gap: 5 }}>
                <Text style={s.text}>{item.label}</Text>
                <Text style={s.note}>
                  {stamp(item.startsAt)} – {stamp(item.endsAt)}
                </Text>
              </View>
              <Text style={s.note}>
                {item.revokedAt
                  ? t("gateRevoked")
                  : Date.parse(item.endsAt) <= Date.now()
                    ? t("gatePast")
                    : t("memberRemove")}
              </Text>
            </Pressable>
          ))}
    </>
  );
  const footer =
    page === "team"
      ? editable && (canDesk || canEntry) && button("addTeammate", () => go("member"))
      : page === "member"
        ? button(
            "addTeammate",
            () => void add(),
            !editable || !(role === "entry" ? canEntry : canDesk) || !/^\S+@\S+\.\S+$/.test(email.trim()),
          )
        : !link &&
          editable &&
          button(
            preview ? "gateMake" : "gatePreview",
            preview ? () => void make() : () => setPreview(true),
            !label.trim() || !validTime || !canEntry,
          );
  const title = t(page === "team" ? "edition.team" : page === "link" ? "gateTemporary" : "addTeammate");
  const problem = error && (
    <Text accessibilityLiveRegion="polite" style={[s.note, { color: "#FF829E" }]}>
      {t("teamFailure")}
    </Text>
  );
  return (
    <StudioBackBoundary enabled {...back}>
      <View
        style={{
          flex: 1,
          paddingTop: top,
          paddingHorizontal: pad,
          paddingBottom: wide ? bottom : inset,
          backgroundColor: c.bg,
        }}
      >
        {owner ? (
          <View style={{ flex: 1, flexDirection: wide ? "row" : "column", gap: wide ? 22 : 0 }}>
            {wide && (
              <View style={{ flex: 1, gap: 20 }}>
                <StationCover event={event} />
                <View style={[s.card, { gap: 0, padding: 0, overflow: "hidden" }]}>
                  {(
                    [
                      ["event", "edition.overview", House],
                      ["social", "social", Share2],
                      ["team", "edition.team", UsersRound],
                      ["manage", "manageEvent", Settings2],
                    ] as const
                  ).map(([dest, key, Icon]) => (
                    <Pressable
                      key={dest}
                      disabled={busy}
                      accessibilityRole="button"
                      style={[
                        s.row,
                        s.line,
                        { paddingHorizontal: 18, backgroundColor: dest === "team" ? "#47172B" : c.panel },
                      ]}
                      onPress={() => (dest === "team" ? go("team") : open(dest))}
                    >
                      <Icon color={c.pink} size={22} />
                      <Text style={[s.text, { flex: 1 }]}>{t(key)}</Text>
                      <ChevronRight size={16} color={c.muted} />
                    </Pressable>
                  ))}
                </View>
              </View>
            )}
            <View
              style={[{ flex: 1 }, wide && { padding: 24, borderRadius: 25, backgroundColor: "#101014" }]}
            >
              <View style={[s.row, { paddingBottom: 16 }]}>
                <FlowBack onPress={back.back} />
                <View style={{ flex: 1, gap: 4 }}>
                  <Text accessibilityRole="header" style={s.title}>
                    {title}
                  </Text>
                  <Text style={s.note} numberOfLines={1}>
                    {event.title}
                  </Text>
                </View>
                {page === "team" && !external && (
                  <StudioFilterButton
                    id="flow-team-filter"
                    ref={anchor}
                    icon={SlidersHorizontal}
                    label={t("teamAssignment")}
                    badge={filters.role ? 1 : 0}
                    onPress={() => setPanel(true)}
                  />
                )}
              </View>
              <FormScrollView
                key={page}
                contentContainerStyle={{ gap: 26, paddingTop: 12, paddingBottom: 20 }}
                style={{ flex: 1 }}
                keyboardDismissMode="on-drag"
                keyboardShouldPersistTaps="handled"
              >
                {page === "team" ? team : page === "link" ? temporary : member}
                {!removal && problem}
              </FormScrollView>
              {!!footer && <View style={{ paddingTop: 14 }}>{footer}</View>}
            </View>
            {panel && (
              <StudioFilterPanel
                title={title}
                groups={[
                  {
                    key: "role",
                    label: t("teamAssignment"),
                    options: [{ value: "", label: t("teamEveryone") }, ...choices],
                  },
                ]}
                values={filters}
                anchor={anchor}
                onClose={() => setPanel(false)}
                onApply={filter}
                count={(draft) =>
                  entry.isError || desk.isError
                    ? "error"
                    : entry.isPending || desk.isPending
                      ? "loading"
                      : rows.filter((m) => !draft.role || draft.role === m.role).length
                }
                onRetry={() => {
                  void entry.refetch();
                  void desk.refetch();
                }}
              />
            )}
            {removal && (
              <AppModal
                title={t("memberRemove")}
                open
                onClose={() => {
                  if (!busy) {
                    remove(undefined);
                    fail(false);
                  }
                }}
              >
                <View style={{ gap: 14 }}>
                  <Text style={s.text}>
                    {t(removal.role === "link" ? "gateRevoke" : "memberConfirm", { name: removal.name })}
                  </Text>
                  <Text style={s.note}>{t("teamRoleOnly")}</Text>
                  {problem}
                  {button("memberRemove", () => void erase(removal))}
                  {button(
                    "teamCancel",
                    () => {
                      remove(undefined);
                      fail(false);
                    },
                    false,
                    true,
                  )}
                </View>
              </AppModal>
            )}
          </View>
        ) : (
          <>
            <FlowBack onPress={exit} />
            <Text style={s.note}>{t("edition.denied")}</Text>
          </>
        )}
        {wide && !busy && dock}
      </View>
    </StudioBackBoundary>
  );
}
const s = StyleSheet.create({
  row: { flexDirection: "row", gap: 12, alignItems: "center" },
  tap: { minHeight: 44, justifyContent: "center" },
  line: { minHeight: 68, paddingVertical: 8, borderBottomWidth: 1, borderColor: c.line },
  button: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 45,
    gap: 8,
    padding: 12,
  },
  title: { fontSize: 24, fontWeight: "700", letterSpacing: -0.8, color: c.ink },
  card: { padding: 17, borderRadius: 20, borderCurve: "continuous", gap: 14, backgroundColor: c.panel },
  sub: { fontSize: 19, letterSpacing: -0.5, fontWeight: "600", color: c.ink },
  note: { fontSize: 14, lineHeight: 20, color: c.muted, flexShrink: 1 },
  text: { fontSize: 16, fontWeight: "600", color: c.ink, flexShrink: 1 },
  avatar: {
    height: 44,
    width: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#27272D",
  },
});
