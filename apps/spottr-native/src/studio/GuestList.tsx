import React, { useEffect, useMemo, useRef, useState } from "react";
import {phoneCopy} from "@packages/app-core/studio/phoneEvent";
import * as Clipboard from "expo-clipboard";
import { Alert, Platform, Pressable, StyleSheet, Switch, useWindowDimensions, View, type ViewInstance } from "react-native";
import { CalendarDays, Minus, Plus, SlidersHorizontal, Ticket, Trash2 } from "lucide-react-native";
import { studioDateParts } from "@packages/app-core/studio/flow";
import { promoIssues, stepInvitationCount, validInvitationCount } from "@packages/app-core/studio/guestForms";
import type { components } from "@packages/api-client/schema";
import { BatchOverview, GuestColumns, GuestPager, GuestRow } from "./GuestTable";
import { filterInvitations, filterPromos, invitationBatches, invitationResults, guestPage, phaseLabel, promoPhase, promoResults } from "@packages/app-core/studio/guestLists";
import type { StudioFilterValues } from "@packages/app-core/studio/filters";
import { useStudioBackStep } from "../dashboard/StudioBack";
import { usePreferences } from "../usePreferences";
import { accountApi } from "../auth/AuthProvider";
import { eventPath, promoPayload } from "../dashboard/data";
import { useDashboardQuery, Field, Select, useAction } from "../dashboard/common";
import { invitationTickets } from "../dashboard/managementData";
import { useInvitationExport } from "../dashboard/useInvitationExport";
import { InvitationBatchPanel } from "./InvitationBatchPanel";
import { InvitationPreview } from "./InvitationPreview";
import { DateTimeField } from "../dashboard/DateTimeField";
import { Text } from "../ui/Text";
import { EventImage, Feedback, Loading } from "../ui/common";
import { FormInput } from "../ui/FormInput";
import { AppModal } from "../ui/AppModal";
import { DesktopForm } from "./DesktopForm";
import { MobileEventNav } from "./MobileEventNav";
import { FlowBack, useFlowText } from "./FlowControls";
import { studioPageHeading, flowColors as c } from "./flowTheme";
import { phonePanel } from "./AccountSections";
import { useStudioDesktop } from "./useStudioDesktop";
import { StudioFilterChips, StudioSearch } from "./StudioFilters";
import { StudioFilterPanel } from "./StudioFilterPanel";
import type { ManagementPart } from "./FlowManage";
type Schema = components["schemas"];
type Invitation = Schema["InvitationTicketResponse"];
type Promo = Schema["PromoCodeResponse"];
type Confirmation = { title: string; items: Invitation[]; permanent?: boolean; promo?: Promo };

export function GuestList({
  workspaceTabs,
  embedded,
  event,
  readOnly,
  busy,
  exit,
  invitations,
  startInvite = false,
}: ManagementPart & { invitations: boolean; startInvite?: boolean; workspaceTabs?:(counts: {invites?: number; codes?: number}) => React.ReactNode }) {
  const phone = !useStudioDesktop();
  const table = phone ? phonePanel : s.table;
  const { t, language } = useFlowText(),
    { copy } = usePreferences("copy");
  const words=phoneCopy(language==="ro");
  const [copied,mark]=useState("");
  const path = eventPath(event.id) + (invitations ? "/invitations" : "/promo-codes");
  const guests = useDashboardQuery<Invitation[] | null>(eventPath(event.id) + "/invitations", invitations || !!workspaceTabs);
  const codes = useDashboardQuery<Promo[] | null>(eventPath(event.id) + "/promo-codes", !invitations || !!workspaceTabs);
  const current = invitations ? guests : codes;
  const action = useAction(),
    pdf = useInvitationExport();
  const [creating, create] = useState(startInvite && invitations),
    [label, setLabel] = useState(""),
    [quantity, qty] = useState("1");
  const [selectedTicket, type] = useState("");
  const ticket = event.ticketTypes.length === 1 ? event.ticketTypes[0]?.id ?? "" : selectedTicket;
  const [page, setPage] = useState(0);
  const [viewing, setViewing] = useState(false);
  const [ticketPage, setTicketPage] = useState(0);
  const { fontScale, width } = useWindowDimensions();
  const compact = !embedded || width<760 || fontScale > 1.1;
  const [expanded, setExpanded] = useState<string>(),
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
    [filters, setFilters] = useState<StudioFilterValues>({});
  const expand = (key?: string) => { setExpanded(key); setViewing(false); setTicketPage(0); };
  const changePage = (index: number) => { setPage(index); expand(); };
  const filter = (values: StudioFilterValues) => { setFilters(values); changePage(0); };
  const anchor = useRef<ViewInstance>(null);
  useEffect(() => {
    busy(action.busy);
    return () => busy(false);
  }, [busy, action.busy]);
  const resetForm = () => {
    create(false);
    setLabel("");
    qty("1");
    type("");
    setCode("");
    setLimit("");
    setPercent("10");
    schedule(false);
    from("");
    to("");
  };
  const back = () => {
    if (action.busy) return;
    if (panel) return show(false);
    if (preview) return display(undefined);
    if (confirm) return ask(undefined);
    if (viewing) return setViewing(false);
    if (invitations && expanded) return expand();
    if (creating) {
      if(embedded) return resetForm();
      const close=()=>{resetForm();if(startInvite) exit();};
      if(label || code || period || limit || quantity!=="1" || percent!=="10" || selectedTicket){
        if(Platform.OS==="web"){if(!window.confirm(words.discard))return;}
        else return Alert.alert(words.discard,undefined,[{text:t("teamCancel"),style:"cancel"},{text:language==="ro"?"Renunță":"Discard",style:"destructive",onPress:close}]);
      }
      return close();
    }
    exit();
  };
  useStudioBackStep(panel || preview || confirm || (invitations && expanded) || creating || action.busy ? back : undefined);
  const title = phone?(invitations?words.guests:words.codes):t(invitations ? "mTickets" : "mPromo"),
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
  const general = copy("invitations.general");
  const visible = (values: StudioFilterValues) => filterInvitations(guests.data ?? [], values, query, general);
  const validCodes = (values: StudioFilterValues) => filterPromos(codes.data ?? [], values, query);
  const invitationsList = useMemo(() => invitationResults(invitations ? guests.data ?? [] : [], filters, query, general),
    [invitations, guests.data, filters, query, general]);
  const codesList = promoResults(invitations ? [] : codes.data ?? [], filters, query);
  const batches = guestPage(invitationsList.batches, page);
  const promoList = guestPage(codesList.rows, page);
  const list = invitations ? batches : promoList;
  const listId = invitations ? "guest-batches" : "guest-codes";
  const batchCount = useMemo(() => invitationBatches(guests.data ?? []).length, [guests.data]);
  let body: Schema["CreatePromoCodePayload"] | undefined;
  const duplicate = codes.data?.some((row) => row.code.toUpperCase() === code.trim().toUpperCase());
  const issues = promoIssues(code, percent, limit, !!duplicate, period ? { start, end } : undefined);
  if (!invitations && !Object.values(issues).some(Boolean)) {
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
      validInvitationCount(quantity)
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
        resetForm();
        search("");
        filter({});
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
      () => {
        ask(undefined);
        if (!value.promo) expand();
      },
    );
  };
  const primary = (id: string, label: string, run: () => void, disabled = false) => (
    <Pressable
      testID={"flow-guests-" + id}
      accessibilityLabel={id === "add" ? button : label}
      accessibilityRole="button"
      disabled={action.busy || disabled}
      onPress={run}
      style={[s.button, embedded && id === "add" && s.add, { opacity: action.busy || disabled ? 0.45 : 1 }]}
    >
      {id === "add" && <Plus color={c.ink} size={19} />}
      {!!label && <Text style={[s.text, compact && id==="add" && { fontSize:13 }]}>{label}</Text>}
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
  const date = studioDateParts(event.startTime, language);
  const submitLabel = invitations
    ? copy("invitations.generate", { count: validInvitationCount(quantity) ? +quantity : 1 })
    : t("mCreateCode");
  const form = <View style={[s.form, phone && phonePanel, phone && {padding:16, gap:18}]}>
    {embedded && <View style={s.event}>
      {!!event.bannerUrl && <EventImage uri={event.bannerUrl} style={s.thumbnail} fallback="neutral" />}
      <View style={{flex:1, gap:4}}>
        <Text style={[s.text,{fontSize:17}]}>{event.title}</Text>
        <Text style={s.note}>{[event.locationName, date.day+" "+date.month, date.time].filter(Boolean).join(" · ")}</Text>
      </View>
    </View>}
    {invitations ? (
    <>
      <Field testID="flow-guest-name" label={t("mLabel")} placeholder={t("mListExample")} value={label} onChange={setLabel} maxLength={120} />
      {event.ticketTypes.length > 1 ? <Select
        label={t("mTier")} icon={Ticket}
        placeholder={copy("invitations.typePlaceholder")}
        value={ticket}
        onChange={type}
        options={event.ticketTypes.map((r) => ({ value: r.id, label: r.name }))}
      /> : <View style={{gap:8}}>
        <Text style={s.text}>{t("mTier")}</Text>
        {event.ticketTypes[0] ? <View style={s.tier}>
          <Ticket size={19} color={c.pink} /><Text style={[s.text,{flexShrink:1}]}>{event.ticketTypes[0].name}</Text>
        </View> : <Text style={s.note}>{copy("invitations.noTicketTypes")}</Text>}
      </View>}
      <View style={[s.divider,{gap:10}]}>
        <View style={[s.row,{justifyContent:"space-between", flexWrap:"wrap"}]}>
          <Text style={s.text}>{copy("invitations.quantity")}</Text>
          <View style={s.stepper}>
            <Pressable accessibilityRole="button" accessibilityLabel={t("mMinus")} disabled={!quantity || +quantity <= 1}
              onPress={() => qty(stepInvitationCount(quantity,-1))} style={s.step}>
              <Minus color={+quantity > 1 ? c.ink : "#74747B"} size={18}/>
            </Pressable>
            <FormInput variant="bare" testID="flow-guest-quantity" accessibilityLabel={copy("invitations.quantity")}
              style={s.number} value={quantity} keyboardType="number-pad" maxLength={3}
              onChangeText={value => qty(value.replace(/\D/g,""))} invalid={!validInvitationCount(quantity)}/>
            <Pressable testID="guest-increment" accessibilityRole="button" accessibilityLabel={t("mPlus")} disabled={+quantity >= 100}
              onPress={() => qty(stepInvitationCount(quantity,1))} style={s.step}>
              <Plus color={+quantity >= 100 ? "#74747B" : c.ink} size={18}/>
            </Pressable>
          </View>
        </View>
        <Text style={[s.note,!validInvitationCount(quantity) && s.error]}>{t("mQuantityHint")}</Text>
      </View>
    </>
  ) : (
    <>
      <View style={{gap:8}}>
        <Field testID="flow-code" label={t("mId")} value={code} placeholder="VIP20"
          onChange={value => setCode(value.toUpperCase())} maxLength={40} />
        <Text style={[s.note, !!code && !!issues.code && s.error]}>{t(duplicate ? "mDuplicate" : "mCodeHint")}</Text>
      </View>
      <View style={s.amounts}>
        <View style={{flexGrow:1,flexBasis:120,gap:8}}>
          <View>
            <Field testID="flow-percent" numeric label={t("mDiscount")} value={percent} maxLength={2}
              inputStyle={{paddingRight:36}} onChange={value => setPercent(value.replace(/\D/g,""))}/>
            <Text pointerEvents="none" style={s.percent}>%</Text>
          </View>
          {!!issues.discount && <Text style={[s.note,s.error]}>{t(issues.discount)}</Text>}
        </View>
        <View style={{flexGrow:1,flexBasis:152,gap:8}}>
          <Field numeric testID="guest-limit" label={t("mMaxUses")} value={limit} maxLength={10}
            onChange={value => setLimit(value.replace(/\D/g,""))} placeholder={t("mUnlimited")}/>
          {!!issues.limit && <Text style={[s.note,s.error]}>{t(issues.limit)}</Text>}
        </View>
      </View>
      <View style={[s.divider,{gap:14}]}>
        <View style={s.row}>
          <CalendarDays color={c.pink} size={20}/>
          <Pressable accessible={false} onPress={() => schedule(!period)} style={{flex:1,gap:3}}>
            <Text style={s.text}>{t("mPeriod")}</Text>
            {!period && <Text style={s.note}>{t("mNoPeriod")}</Text>}
          </Pressable>
          <Switch testID="guest-schedule" accessibilityLabel={t("mPeriod")} value={period}
            onValueChange={schedule} trackColor={{true:c.pink,false:"#414149"}} thumbColor="white"
            {...(Platform.OS === "web" && { activeThumbColor: "white" })}/>
        </View>
        {period && <>
          <DateTimeField label={t("gateFrom")} value={start} onChange={from} />
          <DateTimeField label={t("gateUntil")} value={end} onChange={to} />
          {!!start && !!end && !!issues.period && <Text style={[s.note,s.error]}>{t(issues.period)}</Text>}
        </>}
      </View>
    </>
  )}</View>;
  function batchRows(batch: (typeof batches.items)[number]) {
    const detail = guestPage(batch.items, ticketPage);
    const active = batch.items.filter((item) => item.status === "active"),
      used = batch.items.filter((item) => item.status === "used"),
      revoked = batch.items.filter((item) => item.status === "revoked");
    const isOpen = expanded === batch.id;
    const download = (share: boolean) =>
      void action.run(() => pdf.run(invitationTickets(event, active, copy("invitations.general")), share));
    return (
      <View key={batch.id}>
        <GuestRow phone={phone} compact={compact} expanded={isOpen} toggle={() => {
          expand(isOpen ? undefined : batch.id);
          if(phone && !isOpen) { if(batch.items.length===1 && active[0]) display(active[0]); else setViewing(true); }
        }}
          name={batch.label} caption={batch.ticketType || general} color={active.length ? c.green : c.ink}
          values={[batch.items.length, used.length, active.length]}
          label={[batch.label, batch.ticketType || general, t("mIssue")+" "+batch.items.length,
            t("mUsed")+" "+used.length, t("mActive")+" "+active.length].join(", ")} />
        {isOpen && <BatchOverview used={used.length} total={batch.items.length} tier={batch.ticketType || general}
          busy={action.busy} onExport={active.length ? () => download(false) : undefined} onView={() => setViewing(true)}/>}
        {isOpen && viewing && (
          <InvitationBatchPanel
            page={detail.index}
            hidden={Platform.OS !== "web" && (!!preview || !!confirm)}
            title={batch.label}
            subtitle={(batch.ticketType || general) + " · " + copy("invitations.count", { count: batch.items.length })}
            busy={action.busy}
            onClose={() => setViewing(false)}
            onExport={active.length ? download : undefined}
            pager={detail.pages > 1 && <GuestPager page={detail} name={batch.label} id="guest-tickets" onChange={setTicketPage}/>}
          >
            {action.feedback}
            {detail.items.map((row, i) => {
              const name = copy("invitations.numbered", { number: row.batchIndex ?? detail.start + i + 1 });
              const available = row.status === "active";
              return (
                <View key={row.id} style={[s.row, s.invitation, i > 0 && s.line]}>
                  <Pressable accessibilityRole="button" disabled={action.busy}
                    style={[s.row, { flex: 1 }]} onPress={() => display(row)}>
                    <View style={s.ticketIcon}><Ticket size={18} color="#ff718e" /></View>
                    <Text style={[s.text,{ flex: 1, fontSize: 14 }]}>{name}</Text>
                    <View style={[s.badge, available && {backgroundColor:"#0cbf911c"}]}>
                      <Text style={[s.badgeText, available && {color:c.green}]}>
                        {copy("invitations.batchStatus." + row.status)}
                      </Text>
                    </View>
                  </Pressable>
                  {!readOnly && row.status !== "used" && (
                    <Pressable testID="flow-guests-remove" accessibilityRole="button" disabled={action.busy}
                      accessibilityLabel={copy(available ? "invitations.revoke" : "invitations.remove") + " · " + name}
                      style={s.remove} onPress={() => ask({
                        title: batch.label + " #" + row.batchIndex,
                        items: [row],
                        permanent: row.status === "revoked",
                      })}>
                      <Trash2 size={16} color={c.muted} />
                    </Pressable>
                  )}
                </View>
              );
            })}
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
          </InvitationBatchPanel>
        )}
      </View>
    );
  }
  if (embedded && creating && current.isPending) return <Loading/>;
  if (embedded && creating && current.isError) return <Feedback title={t("loadError")} retry={() => void current.refetch()}/>;
  if(embedded && creating) return <DesktopForm title={button} busy={action.busy}
    dirty={!!label || !!code || period || !!limit || quantity!=="1" || percent!=="10" || (!!ticket && event.ticketTypes.length > 1)} close={back}>
    {form}
    {action.feedback}
    {primary("save",submitLabel,save,!valid || readOnly)}
  </DesktopForm>;
  return (
    <>
      {!embedded && !creating && <MobileEventNav page="guests" disabled={action.busy} />}
      <View style={embedded ? [s.row, { marginBottom: 12 }] : studioPageHeading}>
        {!embedded && <FlowBack onPress={back} />}
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={[s.heading,embedded&&{fontSize:workspaceTabs?compact?23:32:18}]}>{creating ? button : workspaceTabs ? language==="ro"?"Invitații și reduceri":"Invitations and discounts" : title}</Text>
          {(!embedded || !!workspaceTabs) && <Text style={s.note}>{event.title}{workspaceTabs ? " · " + date.day + " " + date.month : ""}</Text>}
        </View>
        {embedded && !readOnly && current.isSuccess && <View style={{minWidth:compact?78:162}}>{primary("add",width<360?"":button,()=>create(true))}</View>}
      </View>
      {workspaceTabs?.({
        invites: guests.isSuccess ? batchCount : undefined,
        codes: codes.isSuccess ? codes.data?.length ?? 0 : undefined,
      })}
      {current.isPending ? (
        <Loading />
      ) : current.isError ? (
        <Feedback title={t("loadError")} retry={() => void current.refetch()} />
      ) : creating ? (
        form
      ) : (
        <View testID={listId} style={{ gap: 12 }}>
          {(!!current.data?.length || !!query || !!Object.keys(filters).length) && <View style={s.row}>
            <StudioSearch testID={listId+"-search"} placeholder={invitations ? copy("invitations.batchSearch") : t("mFindCode")}
              query={query} onQueryChange={text => { search(text); changePage(0); }} />
            <Pressable ref={anchor} testID="flow-guest-filter" accessibilityRole="button"
              accessibilityLabel={copy("common.filters")+" · "+title} onPress={() => show(true)}
              style={[s.row,{ paddingHorizontal:16, borderRadius:24, backgroundColor:"#25252b", gap:6 }]}>
              <SlidersHorizontal color={c.ink} size={17}/><Text style={s.text}>{copy("common.filters")}</Text>
            </Pressable>
          </View>}
          <StudioFilterChips groups={groups} values={filters} onApply={filter} />
          {partial && <Text style={s.note}>{t("mBatchError")}</Text>}
          {list.total > 0 ? <>
            <View style={table}>
              <GuestColumns phone={phone} invitations={invitations} compact={compact} />
              {batches.items.map(batchRows)}
              {promoList.items.map(row => {
                const status = promoPhase(row);
                const uses = row.redemptionsCount + " / " + (row.maxRedemptions ?? "∞");
                const discount = row.discountPercent + "%";
                return <View key={row.id}>
                  <GuestRow promo phone={phone} compact={compact} expanded={expanded === row.id}
                    toggle={() => expand(row.id === expanded ? undefined : row.id)}
                    name={row.code} caption={compact ? discount+" · "+uses+" "+t("mUses").toLowerCase() : ""}
                    color={status === "mActive" ? c.green : status === "mPending" ? "#ffc673" : c.muted}
                    values={[discount, uses, t(phaseLabel[status])]}
                    label={[row.code, discount, t("mUses")+" "+uses, t(phaseLabel[status])].join(", ")} />
                  {expanded === row.id && (
                    <View style={s.details}>
                      <Text style={s.text}>{row.code}</Text>
                      {phone && secondary("copy-code",copied===row.id?words.copied:words.copy,()=>void action.run(async()=>{
                        if(Platform.OS==="web") await navigator.clipboard.writeText(row.code);
                        else if(!await Clipboard.setStringAsync(row.code)) throw new Error("COPY_FAILED");
                        mark(row.id);
                      }))}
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
                    </View>
                  )}
                </View>;
              })}
            </View>
            <View style={s.bottom}>
              {!invitations && <View style={s.summary}>
                {codesList.metrics.map(([key, value]) => <Text style={s.stat} key={key}>
                  {t(key)} <Text style={s.amount}>{value}</Text>
                </Text>)}
              </View>}
              <GuestPager page={list} name={title} id={listId} onChange={changePage}
                summary={invitations ? copy("invitations.range",{start:list.start+1,end:list.end,count:list.total}) : undefined}/>
            </View>
          </> : <View style={[table, {padding: 24}]}>
            <Text style={[s.note,{ textAlign: "center" }]}>
              {current.data?.length ? t("mNoResults") : copy(invitations ? "invitations.empty" : "promoCodes.empty")}
            </Text>
          </View>}
        </View>
      )}
      {!confirm && !viewing && action.feedback}
      {!embedded && creating && (readOnly || current.isPending) && <View style={{minHeight:78}}/>}
      {!embedded && !readOnly && current.isSuccess && (
        <View style={{ flexGrow: 1, justifyContent: "flex-end", paddingTop:24 }}>
          {creating && invitations && !valid && <Text style={[s.note,{marginBottom:10}]}>{!label.trim() ? words.nameRequired :
            !ticket ? copy("invitations.typePlaceholder") : t("mQuantityHint")}</Text>}
          {creating
            ? primary(
                "save",
                submitLabel,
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
  form: { gap:24 },
  event: { flexDirection:"row", gap:12, alignItems:"center", paddingBottom:20, borderBottomWidth:1, borderColor:c.line },
  thumbnail: { width:60, height:48, borderRadius:11 },
  tier: { flexDirection:"row", gap:12, alignItems:"center", backgroundColor:c.panel, borderRadius:16, paddingHorizontal:15, minHeight:50 },
  divider: { borderTopWidth:1, borderColor:c.line, paddingTop:20 },
  stepper: { flexDirection:"row", alignItems:"center", borderRadius:24, backgroundColor:"#28282E" },
  step: { width:44, height:44, justifyContent:"center", alignItems:"center" },
  number: { color:c.ink, fontWeight:"600", fontSize:17, minHeight:44, width:52, textAlign:"center", borderRadius:12 },
  amounts: { flexDirection:"row", gap:14, flexWrap:"wrap" },
  percent: { position:"absolute", right:15, bottom:16, fontWeight:"600", fontSize:16, color:c.muted },
  error: { color:"#FF7294" },
  add: { minHeight: 42, paddingVertical: 9, paddingHorizontal: 16 },
  table: { backgroundColor: c.panel, borderRadius: 17, borderCurve: "continuous", overflow: "hidden", borderWidth: 1, borderColor: c.line },
  invitation: { minHeight: 64, gap: 4 },
  ticketIcon: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: 12, backgroundColor: "#ff31551a" },
  badge: { borderRadius: 99, paddingHorizontal: 10, paddingVertical: 5, backgroundColor: "#ffffff10" },
  badgeText: { fontSize: 12, fontWeight: "600", color: c.muted },
  remove: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  details: { backgroundColor: "#101013", gap: 8, padding: 14 },
  bottom: { flexDirection: "row", gap: 8, flexWrap: "wrap", alignItems: "center" },
  summary: { flexDirection: "row", gap: 12, flexWrap: "wrap" },
  stat: { fontSize: 13, color: c.muted },
  amount: { fontSize: 13, color: c.ink, fontWeight: "600" },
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
