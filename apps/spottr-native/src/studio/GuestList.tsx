import React, { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View, type ViewInstance } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { BadgePercent, ChevronRight, Gift, Plus, SlidersHorizontal, Ticket } from "lucide-react-native";
import type { components } from "@packages/api-client/schema";
import { normalizeStudioSearch, type StudioFilterValues } from "@packages/app-core/studio/filters";
import { useStudioBackStep } from "../dashboard/StudioBack";
import { usePreferences } from "../usePreferences";
import { accountApi } from "../auth/AuthProvider";
import { eventPath, promoPayload } from "../dashboard/data";
import { useDashboardQuery, Field, Select, useAction } from "../dashboard/common";
import { invitationBatches, invitationTickets } from "../dashboard/managementData";
import { useInvitationExport } from "../dashboard/useInvitationExport";
import { InvitationPreview } from "./InvitationPreview";
import { DateTimeField } from "../dashboard/DateTimeField";
import { Text } from "../ui/Text";
import { Feedback, Loading } from "../ui/common";
import { AppModal } from "../ui/AppModal";
import { DesktopForm } from "./DesktopForm";
import { FlowBack, useFlowText } from "./FlowControls";
import { flowColors as c } from "./flowTheme";
import { StudioFilterButton, StudioFilterChips, StudioSearch } from "./StudioFilters";
import { StudioFilterPanel } from "./StudioFilterPanel";
import type { ManagementPart } from "./FlowManage";
type Schema = components["schemas"];
type Invitation = Schema["InvitationTicketResponse"];
type Promo = Schema["PromoCodeResponse"];
type Confirmation = { title: string; items: Invitation[]; permanent?: boolean; promo?: Promo };
function phase(row: Promo) {
  if (
    !row.active ||
    (row.endsAt && Date.parse(row.endsAt) <= Date.now()) ||
    (row.maxRedemptions != null && row.redemptionsCount >= row.maxRedemptions)
  )
    return "mClosed";
  if (row.startsAt && Date.parse(row.startsAt) > Date.now()) return "mPending";
  return "mActive";
}
export function GuestList({
  embedded,
  event,
  readOnly,
  busy,
  exit,
  invitations,
}: ManagementPart & { invitations: boolean }) {
  const { t } = useFlowText(),
    { copy } = usePreferences("copy");
  const path = eventPath(event.id) + (invitations ? "/invitations" : "/promo-codes");
  const guests = useDashboardQuery<Invitation[] | null>(eventPath(event.id) + "/invitations", invitations);
  const codes = useDashboardQuery<Promo[] | null>(eventPath(event.id) + "/promo-codes", !invitations);
  const current = invitations ? guests : codes;
  const action = useAction(),
    pdf = useInvitationExport();
  const [creating, create] = useState(false),
    [label, setLabel] = useState(""),
    [quantity, qty] = useState("1");
  const [ticket, type] = useState(event.ticketTypes.length === 1 ? (event.ticketTypes[0]?.id ?? "") : "");
  const [expanded, expand] = useState<string>(),
    [preview, display] = useState<Invitation>();
  const [code, setCode] = useState(""),
    [percent, setPercent] = useState("10"),
    [limit, setLimit] = useState("");
  const [period, schedule] = useState(false),
    [start, from] = useState(""),
    [end, to] = useState("");
  const [partial, report] = useState(false),
    [confirm, ask] = useState<Confirmation>();
  const [query, search] = useState(""),
    [panel, show] = useState(false),
    [filters, filter] = useState<StudioFilterValues>({});
  const anchor = useRef<ViewInstance>(null);
  useEffect(() => {
    busy(action.busy);
    return () => busy(false);
  }, [busy, action.busy]);
  const back = () => {
    if (action.busy) return;
    if (panel) return show(false);
    if (preview) return display(undefined);
    if (confirm) return ask(undefined);
    if (creating) return create(false);
    exit();
  };
  useStudioBackStep(panel || preview || confirm || creating || action.busy ? back : undefined);
  const title = t(invitations ? "mTickets" : "mPromo"),
    button = t(invitations ? "mNewInv" : "mNewCode");
  const all = { value: "", label: t("teamEveryone") };
  const types = Array.from(
    new Set((guests.data ?? []).map((r) => r.ticketType || copy("invitations.general"))),
  );
  const options = (...keys: string[]) => [all, ...keys.map((value) => ({ value, label: t(value) }))];
  const groups = invitations
    ? [
        {
          key: "status",
          label: t("mStatus"),
          options: [
            all,
            ...(["active", "used", "revoked"] as const).map((value) => ({
              value,
              label: copy("invitations.status." + value),
            })),
          ],
        },
        {
          key: "tier",
          label: t("mType"),
          options: [all, ...types.map((value) => ({ value, label: value }))],
        },
      ]
    : [
        { key: "status", label: t("mStatus"), options: options("mActive", "mPending", "mClosed") },
        { key: "usage", label: t("mUsage"), options: options("mUsed", "mUnused") },
      ];
  const text = normalizeStudioSearch(query);
  const visible = (v: StudioFilterValues) =>
    (guests.data ?? []).filter(
      (r) =>
        (!v.status || v.status === r.status) &&
        (!v.tier || v.tier === (r.ticketType || copy("invitations.general"))) &&
        normalizeStudioSearch(r.label + " " + (r.ticketType ?? "")).includes(text),
    );
  const validCodes = (v: StudioFilterValues) =>
    (codes.data ?? []).filter(
      (r) =>
        (!v.status || phase(r) === v.status) &&
        (!v.usage || v.usage === (r.redemptionsCount ? "mUsed" : "mUnused")) &&
        normalizeStudioSearch(r.code).includes(text),
    );
  const rows = invitations ? visible(filters) : [],
    promos = invitations ? [] : validCodes(filters),
    batches = invitationBatches(rows);
  const counts = invitations
    ? ([
        ["mIssue", rows.length],
        ["mUsed", rows.filter((r) => r.status === "used").length],
        ["mActive", rows.filter((r) => r.status === "active").length],
      ] as const)
    : ([
        ["mUses", promos.reduce((sum, r) => sum + r.redemptionsCount, 0)],
        [
          "mLimit",
          promos.some((r) => r.maxRedemptions == null)
            ? "—"
            : promos.reduce((sum, r) => sum + (r.maxRedemptions ?? 0), 0),
        ],
        [
          "mDiscount",
          Array.from(new Set(promos.map((r) => r.discountPercent))).length === 1
            ? promos[0]?.discountPercent + "%"
            : "—",
        ],
      ] as const);
  let body: Schema["CreatePromoCodePayload"] | undefined;
  const duplicate = codes.data?.some((row) => row.code.toUpperCase() === code.trim().toUpperCase());
  if (!invitations && !duplicate && (!period || Date.parse(start) < Date.parse(end))) {
    try {
      body = {
        ...promoPayload(code, percent, limit),
        ...(period ? { startsAt: new Date(start).toISOString(), endsAt: new Date(end).toISOString() } : {}),
      };
    } catch {
      body = undefined;
    }
  }
  const valid = invitations
    ? !!label.trim() &&
      event.ticketTypes.some((r) => r.id === ticket) &&
      /^[1-9]\d{0,2}$/.test(quantity) &&
      +quantity <= 100
    : !!body;
  const save = () => {
    if (!valid || readOnly) return;
    void action.run(
      () =>
        accountApi(path, {
          method: "POST",
          body: invitations ? { label: label.trim(), ticketTypeId: ticket, quantity: +quantity } : body,
        }),
      undefined,
      () => {
        create(false);
        search("");
        filter({});
        setLabel("");
        qty("1");
        setCode("");
        setLimit("");
        setPercent("10");
        schedule(false);
        from("");
        to("");
      },
    );
  };
  const erase = (value: Confirmation) => {
    if (readOnly) return;
    report(false);
    void action.run(
      async () => {
        if (value.promo) return accountApi(path + "/" + value.promo.id, { method: "DELETE" });
        let rejected = false;
        for (let i = 0; i < value.items.length; i += 5) {
          const results = await Promise.allSettled(
            value.items
              .slice(i, i + 5)
              .map((r) =>
                accountApi(path + "/" + r.id + (value.permanent ? "/permanent" : ""), { method: "DELETE" }),
              ),
          );
          if (results.some((r) => r.status === "rejected")) rejected = true;
        }
        if (rejected) report(true);
      },
      undefined,
      () => ask(undefined),
    );
  };
  const primary = (id: string, label: string, run: () => void, disabled = false) => (
    <Pressable
      testID={"flow-guests-" + id}
      accessibilityRole="button"
      disabled={action.busy || disabled}
      onPress={run}
      style={[s.button, { opacity: action.busy || disabled ? 0.45 : 1 }]}
    >
      {id === "add" && <Plus color={c.ink} size={19} />}
      <Text style={s.text}>{label}</Text>
    </Pressable>
  );
  const secondary = (id: string, label: string, run: () => void) => (
    <Pressable
      accessibilityRole="button"
      testID={"flow-guests-" + id}
      disabled={action.busy}
      style={s.secondary}
      onPress={run}
    >
      <Text style={[s.text, { color: "#FF7294", fontSize: 14 }]}>{label}</Text>
    </Pressable>
  );
  const form = invitations ? (
    <>
      <Field testID="flow-guest-name" label={t("mLabel")} value={label} onChange={setLabel} maxLength={120} />
      <Select
        label={t("mType")}
        value={ticket}
        onChange={type}
        options={event.ticketTypes.map((r) => ({ value: r.id, label: r.name }))}
      />
      {!event.ticketTypes.length && <Text style={s.note}>{copy("invitations.noTicketTypes")}</Text>}
      <Field
        testID="flow-guest-quantity"
        numeric
        label={copy("invitations.quantity")}
        value={quantity}
        onChange={qty}
        maxLength={3}
      />
      <Text style={s.note}>{copy("invitations.quantityHint")}</Text>
    </>
  ) : (
    <>
      <Field
        testID="flow-code"
        label={t("mId")}
        value={code}
        onChange={(v) => setCode(v.toUpperCase())}
        maxLength={40}
      />
      <Field
        testID="flow-percent"
        numeric
        label={t("mDiscountField")}
        value={percent}
        onChange={setPercent}
      />
      <Field
        numeric
        label={t("mLimit")}
        value={limit}
        onChange={setLimit}
        placeholder={copy("promoCodes.limitPlaceholder")}
      />
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: period }}
        onPress={() => schedule(!period)}
        style={s.row}
      >
        <Text style={s.text}>
          {period ? "✓  " : "+  "}
          {t("mSchedule")}
        </Text>
      </Pressable>
      {period && (
        <>
          <DateTimeField label={t("gateFrom")} value={start} onChange={from} />
          <DateTimeField label={t("gateUntil")} value={end} onChange={to} />
        </>
      )}
      {!!code && !body && <Text style={s.note}>{t(duplicate ? "mDuplicate" : "mCodeError")}</Text>}
    </>
  );
  const controls = (
    <>
      {((current.data?.length ?? 0) > 6 || query !== "") && (
        <View style={s.row}>
          <StudioSearch placeholder={t("mSearch")} query={query} onQueryChange={search} />
        </View>
      )}
      <StudioFilterChips groups={groups} values={filters} onApply={filter} />
      {(!embedded || !!query || (current.data?.length??0)>6) && <LinearGradient
        style={[s.card, s.row, { paddingVertical: 28 }]}
        colors={["#241A25", "#311D28", "#602038"]}
        start={{ x: 0, y: 0.6 }}
        end={{ x: 1, y: 0.3 }}
      >
        {counts.map(([k, n]) => (
          <View key={k} style={{ flex: 1, gap: 12 }}>
            <Text style={s.note}>{t(k)}</Text>
            <Text style={s.heading}>{n}</Text>
          </View>
        ))}
      </LinearGradient>}
    </>
  );
  function batchRows(batch: (typeof batches)[number]) {
    const active = batch.items.filter((item) => item.status === "active"),
      used = batch.items.filter((item) => item.status === "used"),
      revoked = batch.items.filter((item) => item.status === "revoked");
    const isOpen = expanded === batch.id;
    const download = (share: boolean) =>
      void action.run(() => pdf.run(invitationTickets(event, active, copy("invitations.general")), share));
    return (
      <View style={s.card} key={batch.id}>
        <Pressable
          testID="flow-guest-batch"
          accessibilityRole="button"
          accessibilityState={{ expanded: isOpen }}
          onPress={() => expand(isOpen ? undefined : batch.id)}
          style={s.row}
        >
          <Gift color={c.pink} size={19} />
          <View style={{ flex: 1, gap: 5 }}>
            <Text style={s.text}>{batch.label}</Text>
            <Text style={s.note}>
              {batch.ticketType} · {copy("invitations.statusCount.used", { count: used.length })}
            </Text>
          </View>
          <Text style={s.note}>{batch.items.length}</Text>
          <ChevronRight size={16} color={c.muted} />
        </Pressable>
        {isOpen && (
          <>
            {!!active.length && (
              <View style={[s.row, { flexWrap: "wrap" }]}>
                {secondary("pdf", copy("invitations.downloadPdf"), () => download(false))}
                {secondary("share", copy("invitations.share"), () => download(true))}
              </View>
            )}
            {batch.items.map((row, i) => (
              <View key={row.id} style={[s.row, s.line]}>
                <Pressable
                  accessibilityRole="button"
                  style={[s.row, { flex: 1 }]}
                  onPress={() => display(row)}
                >
                  <Ticket size={17} color={c.ink} />
                  <Text style={s.text}>
                    #{row.batchIndex ?? i + 1} · {copy("invitations.status." + row.status)}
                  </Text>
                </Pressable>
                {!readOnly &&
                  row.status !== "used" &&
                  secondary(
                    "remove",
                    copy(row.status === "active" ? "invitations.revoke" : "invitations.remove"),
                    () =>
                      ask({
                        title: batch.label + " #" + row.batchIndex,
                        items: [row],
                        permanent: row.status === "revoked",
                      }),
                  )}
              </View>
            ))}
            {!readOnly &&
              (active.length > 1 || (!active.length && revoked.length > 1)) &&
              secondary(
                "batch",
                copy(active.length ? "invitations.revokeBatch" : "invitations.removeBatch", {
                  count: active.length || revoked.length,
                }),
                () =>
                  ask({
                    title: batch.label,
                    items: active.length ? active : revoked,
                    permanent: !active.length,
                  }),
              )}
          </>
        )}
      </View>
    );
  }
  if(embedded && creating) return <DesktopForm title={button} busy={action.busy}
    dirty={!!label || !!code || period || !!limit || quantity!=="1" || percent!=="10"} close={back}>
    {form}
    {action.feedback}
    {primary("save",invitations ? copy("invitations.generate",{count:Number(quantity)||0}) : button,save,!valid)}
  </DesktopForm>;
  return (
    <>
      <View style={s.row}>
        {!embedded && <FlowBack onPress={back} />}
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={[s.heading,embedded&&{fontSize:18}]}>{creating ? button : title}</Text>
          {!embedded && <Text style={s.note}>{event.title}</Text>}
        </View>
        {!creating && (
          <StudioFilterButton
            ref={anchor}
            id="flow-guest-filter"
            label={copy("common.filters")}
            icon={SlidersHorizontal}
            onPress={() => show(true)}
            badge={Object.keys(filters).length}
          />
        )}
        {embedded && !readOnly && current.isSuccess && <View style={{minWidth:162}}>{primary("add",button,()=>create(true))}</View>}
      </View>
      {current.isPending ? (
        <Loading />
      ) : current.isError ? (
        <Feedback title={t("loadError")} retry={() => void current.refetch()} />
      ) : creating ? (
        form
      ) : (
        <>
          {controls}
          {!embedded && invitations && <Text style={[s.heading, { fontSize: 19 }]}>{t("mBatches")}</Text>}
          {partial && <Text style={s.note}>{t("mBatchError")}</Text>}
          {invitations
            ? batches.map(batchRows)
            : promos.map((row) => (
                <View key={row.id} style={s.card}>
                  <Pressable
                    testID="flow-code-row"
                    accessibilityRole="button"
                    onPress={() => expand(row.id === expanded ? undefined : row.id)}
                    style={s.row}
                  >
                    <BadgePercent size={19} color={c.pink} />
                    <View style={{ flex: 1, gap: 5 }}>
                      <Text style={s.text}>
                        {row.code} · {row.discountPercent}%
                      </Text>
                      <Text style={s.note}>
                        {row.redemptionsCount}
                        {row.maxRedemptions ? " / " + row.maxRedemptions : ""} {copy("promoCodes.uses")}
                      </Text>
                    </View>
                    <Text style={[s.note, phase(row) === "mActive" && { color: c.green }]}>
                      {t(phase(row))}
                    </Text>
                    <ChevronRight size={17} color={c.muted} />
                  </Pressable>
                  {expanded === row.id && (
                    <>
                      {!!row.startsAt && (
                        <Text style={s.note}>
                          {t("gateFrom")} {new Date(row.startsAt).toLocaleString()}
                        </Text>
                      )}
                      {!!row.endsAt && (
                        <Text style={s.note}>
                          {t("gateUntil")} {new Date(row.endsAt).toLocaleString()}
                        </Text>
                      )}
                      {row.active &&
                        !readOnly &&
                        secondary("deactivate", copy("promoCodes.deactivate"), () =>
                          ask({ title: row.code, items: [], promo: row }),
                        )}
                    </>
                  )}
                </View>
              ))}
          {!(invitations ? rows : promos).length && (
            <Text style={s.note}>
              {current.data?.length
                ? t("mNoResults")
                : copy(invitations ? "invitations.empty" : "promoCodes.empty")}
            </Text>
          )}
          <Text style={s.note}>{t(invitations ? "mHow" : "mDiscountHint")}</Text>
        </>
      )}
      {!confirm && action.feedback}
      {!embedded && !readOnly && current.isSuccess && (
        <View style={{ flexGrow: 1, justifyContent: "flex-end" }}>
          {creating
            ? primary(
                "save",
                invitations ? copy("invitations.generate", { count: Number(quantity) || 0 }) : button,
                save,
                !valid,
              )
            : primary("add", button, () => create(true))}
        </View>
      )}
      {panel && (
        <StudioFilterPanel
          title={title}
          groups={groups}
          values={filters}
          anchor={anchor}
          onApply={filter}
          onClose={() => show(false)}
          count={(v) =>
            current.isPending
              ? "loading"
              : current.isError
                ? "error"
                : (invitations ? visible(v) : validCodes(v)).length
          }
          onRetry={() => void current.refetch()}
        />
      )}
      {confirm && (
        <AppModal
          title={confirm.title}
          presentation="sheet"
          dismissible={!action.busy}
          open
          onClose={() => {
            if (!action.busy) ask(undefined);
          }}
        >
          <View style={{ gap: 14 }}>
            <Text style={s.text}>
              {confirm.promo
                ? copy("promoCodes.deactivate")
                : copy(confirm.permanent ? "invitations.removeBatch" : "invitations.revokeBatch", {
                    count: confirm.items.length,
                  })}
            </Text>
            {action.feedback}
            {primary("confirm", t("mConfirm"), () => erase(confirm))}
            {secondary("cancel", t("teamCancel"), () => ask(undefined))}
          </View>
        </AppModal>
      )}
      {preview && <InvitationPreview event={event} invitation={preview} onClose={() => display(undefined)} />}
      {pdf.node}
    </>
  );
}
const s = StyleSheet.create({
  card: { backgroundColor: c.panel, borderRadius: 20, borderCurve: "continuous", gap: 10, padding: 16 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 },
  line: { borderTopWidth: 1, borderColor: c.line },
  button: {
    flexDirection: "row",
    gap: 9,
    backgroundColor: c.pink,
    minHeight: 54,
    borderRadius: 38,
    alignItems: "center",
    justifyContent: "center",
    padding: 12,
  },
  secondary: { minHeight: 44, justifyContent: "center", alignItems: "center" },
  heading: { fontWeight: "700", fontSize: 24, color: c.ink, letterSpacing: -0.7 },
  text: { fontWeight: "600", color: c.ink, fontSize: 15, flexShrink: 1 },
  note: { fontSize: 14, color: c.muted, lineHeight: 20, flexShrink: 1 },
});
