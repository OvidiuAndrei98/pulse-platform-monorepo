import { AppModal } from '../ui/AppModal';
import { useIsFocused } from '@react-navigation/native';
import { ActionButton } from '../ui/ActionButton';
import { AccentPressable } from '../ui/AccentPressable';
import { GlassSurface } from '../ui/GlassSurface';
import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import {
  ArrowUpRight,
  Building2,
  Camera,
  Check,
  ChevronRight,
  Globe2,
  KeyRound,
  Receipt,
  Ticket,
  UserRound,
  type LucideIcon,
} from "lucide-react-native";
import { accountApi, useAuth } from "../auth/AuthProvider";
import { usePreferences } from "../usePreferences";
import { Text } from "../ui/Text";
import { EventImage, Feedback, Loading, useOpenLink } from "../ui/common";
import { formatDate } from "../data/events";
import { useTickets } from "../data/useTickets";
import { useOrders } from "../data/useOrders";
import { personalOrderSummary, orderTotalBani, orderStatusKey } from "@packages/app-core/checkout/orderHistory";
import {
  TicketSheet,
  ticketStatus,
  type UserTicket,
} from "../profile/TicketSheet";
import { uploadProfileAvatar } from "../profile/avatar";
import { OrganizerAccountClosure } from "../profile/OrganizerAccountClosure";
import { formatRon } from "@packages/app-core/events/serviceFee";
import { Action, Field, dColors as colors, useAction } from "./common";
import type { OrganizerProfile } from "./data";
import { Grid } from "./managementUi";
import { DashboardTitle } from "./DashboardOverview";

export function DashboardProfile({
  profile,
  loading,
  error,
  retry,
  onCompany,
}: {
  profile?: OrganizerProfile;
  loading: boolean;
  error: boolean;
  retry(): void;
  onCompany(): void;
}) {
  const auth = useAuth('account'),
    { copy, language, setLanguage } = usePreferences(),
    { width } = useWindowDimensions();
  const edit = useAction(),
    avatar = useAction(),
    password = useAction(),
    lang = useAction();
  const [name, setName] = useState(auth.user?.username ?? ""),
    [bio, setBio] = useState(auth.user?.bio ?? ""),
    [attempted, setAttempted] = useState(false),
    [sent, setSent] = useState(false),
    [saved, setSaved] = useState(false);
  useEffect(() => {
    setName(auth.user?.username ?? "");
    setBio(auth.user?.bio ?? "");
  }, [auth.user?.id, auth.user?.username, auth.user?.bio]);
  useEffect(() => {
    setSaved(false);
    setSent(false);
    setAttempted(false);
  }, [auth.user?.id]);
  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(false), 1600);
    return () => clearTimeout(timer);
  }, [saved]);
  const compact = width < 640,
    columns = width >= 768,
    companyReady = profile?.verificationStatus === "approved";
  const smallLabel = {
    fontSize: 11,
    fontWeight: "600",
    letterSpacing: 0.55,
    textTransform: "uppercase",
    color: colors.muted,
  } as const;
  const section = (
    title: string,
    Icon: LucideIcon,
    children: React.ReactNode,
  ) => (
    <View
      style={{
        flexGrow: 1,
        borderRadius: 24,
        borderWidth: 1,
        borderColor: "#ffffff1a",
        backgroundColor: "#ffffff0d",
        padding: 24,
        gap: 20,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          gap: 10,
          alignItems: "center",
          borderBottomWidth: 1,
          borderColor: "#ffffff0d",
          paddingBottom: 8,
        }}
      >
        <Icon size={16} color={colors.accent} />
        <Text
          style={{
            color: colors.text,
            fontSize: 14,
            fontWeight: "600",
            letterSpacing: 0.35,
          }}
        >
          {title}
        </Text>
      </View>
      {children}
    </View>
  );
  return (
    <>
      {width >= 1024 ? <DashboardTitle title={copy("organizerProfile.title")} subtitle={copy("organizerProfile.subtitle")}/> :
        <Text style={purchaseStyles.detail}>{copy("organizerProfile.subtitle")}</Text>}
      <View style={{ flexDirection:"row",alignItems:"center",gap:16 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={copy("profile.changeAvatar")}
          disabled={avatar.busy}
          onPress={() =>
            void avatar.run(() => uploadProfileAvatar(auth.controller))
          }
          style={{
            width: 64,
            height: 64,
            borderRadius: 32,
            borderWidth: 2,
            borderColor: "#ff004466",
            backgroundColor: "#ffffff0d",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {auth.user?.avatarUrl ? (
            <EventImage
              uri={auth.user.avatarUrl}
              style={{ width: 60, height: 60, borderRadius: 30 }}
            />
          ) : (
            <UserRound size={32} color={colors.muted} />
          )}
          <GlassSurface tintColor={colors.accent}
            style={{
              position: "absolute",
              bottom: -1,
              right: -1,
              width: 28,
              height: 28,
              borderRadius: 14,
              borderWidth: 1,
              borderColor: "#000",
              backgroundColor: colors.accent,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Camera size={14} color="#fff" />
          </GlassSurface>
        </Pressable>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={{ color: colors.text, fontSize: 20, fontWeight: "600" }}>
            {auth.user?.username || copy("organizerProfile.userFallback")}
          </Text>
          <Text style={{ color: colors.muted, fontSize: 12 }}>
            {auth.user?.email}
          </Text>
          {avatar.feedback}
        </View>
      </View>
      <View
        style={{
          borderRadius: 12,
          borderWidth: 1,
          borderColor: "#ffffff1a",
          backgroundColor: "#ffffff08",
          padding: 20,
          gap: 16,
          flexDirection: compact ? "column" : "row",
          alignItems: compact ? undefined : "center",
        }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 12,
            flex: compact ? undefined : 1,
          }}
        >
          <View
            style={{
              width: 44,
              height: 44,
              borderRadius: 8,
              backgroundColor: companyReady ? "#ff004426" : "#fbbf241a",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Building2
              size={20}
              color={companyReady ? colors.accent : "#fcd34d"}
            />
          </View>
          <View style={{ flex: 1, gap: 4 }}>
            {loading ? (
              <Loading />
            ) : (
              <>
                <Text
                  style={{
                    fontSize: 14,
                    fontWeight: "600",
                    color: colors.text,
                  }}
                >
                  {profile?.companyName || copy("dashboard.companyMissing")}
                </Text>
                <Text
                  style={{
                    fontSize: 12,
                    color: companyReady ? colors.accent : colors.muted,
                  }}
                >
                  {copy(
                    companyReady
                      ? "dashboard.companyVerified"
                      : profile?.verificationStatus === "pending"
                        ? "organizerProfile.companyPending"
                        : profile?.verificationStatus === "rejected"
                          ? "organizerProfile.companyRejected"
                          : "dashboard.companyRequired",
                    { cui: profile?.cui ?? "" },
                  )}
                </Text>
              </>
            )}
          </View>
        </View>
        {!loading && !companyReady && (
          <Action
            secondary
            icon={ArrowUpRight}
            title={copy("organizerProfile.configureCompany")}
            onPress={onCompany}
            style={{
              minHeight: 40,
              paddingVertical: 10,
              paddingHorizontal: 12,
              borderColor: "#ff004459",
            }}
            textStyle={{ fontSize: 12, color: colors.accent }}
          />
        )}
      </View>
      {error && (
        <Feedback compact title={copy("feedback.loadFailed")} retry={retry} />
      )}
      <Grid md={2} gap={24}>
        {section(
          copy("organizerProfile.publicDetails"),
          UserRound,
          <View style={{ gap: 16 }}>
            <View style={{ gap: 6 }}>
              <Text style={smallLabel}>{copy("profile.displayName")}</Text>
              <Field
                hideLabel
                label={copy("profile.displayName")}
                value={name}
                onChange={(value) => {
                  setName(value);
                  setSaved(false);
                }}
                maxLength={50}
                inputStyle={{
                  borderRadius: 12,
                  paddingHorizontal: 16,
                  backgroundColor: "#ffffff0d",
                }}
                error={
                  attempted && name.trim().length < 3
                    ? copy("profile.displayNameTooShort")
                    : undefined
                }
              />
            </View>
            <View style={{ gap: 6 }}>
              <Text style={smallLabel}>{copy("profile.bio")}</Text>
              <Field
                hideLabel
                label={copy("profile.bio")}
                value={bio}
                onChange={setBio}
                maxLength={500}
                multiline
                placeholder={copy("profile.bioPlaceholder")}
                inputStyle={{
                  borderRadius: 12,
                  padding: 14,
                  backgroundColor: "#ffffff0d",
                  minHeight: 90,
                }}
              />
            </View>
            {edit.feedback}
            <Action
              title={copy(
                edit.busy
                  ? "profile.saving"
                  : saved
                    ? "profile.saved"
                    : "profile.saveChanges",
              )}
              icon={saved ? Check : undefined}
              disabled={edit.busy}
              onPress={() => {
                setAttempted(true);
                if (name.trim().length < 3) return;
                void edit.run(
                  () =>
                    auth.controller.update({
                      username: name.trim(),
                      bio: bio.trim(),
                    }),
                  "profile.updateSuccess",
                  () => setSaved(true),
                );
              }}
              style={{
                minHeight: 40,
                paddingVertical: 10,
                borderRadius: 12,
                alignSelf: compact ? "stretch" : "flex-start",
              }}
              textStyle={{ fontSize: 12, fontWeight: "700" }}
            />
          </View>,
        )}
        {section(
          copy("organizerProfile.passwordSecurity"),
          KeyRound,
          <View style={{ gap: 16 }}>
            <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 19 }}>
              {copy("profile.resetHint", {
                email: auth.user?.email || copy("profile.yourAccount"),
              })}
            </Text>
            {password.feedback}
            <Action
              title={copy(
                password.busy
                  ? "profile.sending"
                  : sent
                    ? "profile.linkSent"
                    : "profile.resetPassword",
              )}
              icon={sent ? Check : undefined}
              disabled={!auth.user?.email || password.busy || sent}
              onPress={() =>
                void password.run(
                  () =>
                    accountApi("/auth/forgot-password", {
                      method: "POST",
                      body: { email: auth.user?.email },
                      token: null,
                    }),
                  undefined,
                  () => setSent(true),
                )
              }
              style={{
                minHeight: 40,
                paddingVertical: 10,
                borderRadius: 12,
                alignSelf: compact ? "stretch" : "flex-start",
              }}
              textStyle={{ fontSize: 12, fontWeight: "700" }}
            />
          </View>,
        )}
        {section(
          copy("profile.language"),
          UserRound,
          <>
            <Pressable
              accessibilityRole="button"
              disabled={lang.busy}
              onPress={() => {
                const next = language === "ro" ? "en" : "ro";
                void lang.run(
                  () => auth.controller.update({ preferredLanguage: next }),
                  undefined,
                  (value) => {
                    if (value) setLanguage(next);
                  },
                );
              }}
              style={{
                marginHorizontal: -8,
                marginVertical: -8,
                borderWidth: 1,
                borderColor: "#ffffff1a",
                borderRadius: 8,
                paddingHorizontal: 16,
                paddingVertical: 14,
                flexDirection: "row",
                gap: 12,
                alignItems: "center",
              }}
            >
              <View
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 16,
                  backgroundColor: "#ffffff0f",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Globe2 size={16} color={colors.muted} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text
                  style={{
                    fontSize: 14,
                    fontWeight: "600",
                    color: colors.text,
                  }}
                >
                  {copy("profile.language")}
                </Text>
                <Text style={{ fontSize: 12, color: colors.muted }}>
                  {copy(
                    language === "ro" ? "profile.romanian" : "profile.english",
                  )}
                </Text>
              </View>
              <ChevronRight size={16} color={colors.muted} />
            </Pressable>
            {lang.feedback}
          </>,
        )}
      </Grid>
      <OrganizerAccountClosure />
    </>
  );
}

export function DashboardPurchases() {
  const [tab, setTab] = useState<"tickets" | "orders">("tickets");
  const [ticket, setTicket] = useState<UserTicket | null>(null);
  const [orderId, setOrderId] = useState<string>();
  const { copy, language } = usePreferences();
  const { width } = useWindowDimensions();
  const focused = useIsFocused();
  const tickets = useTickets(focused && tab === "tickets", !!ticket);
  const orders = useOrders(tab === "orders");
  const query = tab === "tickets" ? tickets : orders;
  const order = orders.data?.find(item => item.id === orderId);
  const detail = order && personalOrderSummary(order);
  const link = useOpenLink();
  const s = purchaseStyles;
  const empty = tab === "tickets" ? "purchases.noTickets" : "purchases.noOrders";
  return <>
    {width >= 1024 && <DashboardTitle title={copy("purchases.title")} />}
    <Text style={s.detail}>{copy("dashboardNav.personalOrders")}</Text>
    <View testID="purchases-switch" style={{flexDirection:"row",flexWrap:"wrap",gap:4}}>
      {(["tickets","orders"] as const).map(value => <ActionButton key={value} accessibilityRole="tab"
        accessibilityState={{selected:tab===value}} tone={tab === value ? "secondary" : "ghost"}
        onPress={()=>setTab(value)} title={copy("purchases."+value)}/>)}
    </View>
    {query.isPending ? <Loading/> : query.isError ?
      <Feedback title={copy("feedback.loadFailed")} retry={()=>void query.refetch()}/> :
      !query.data?.length ? <View style={{padding:24,gap:8,alignItems:"center"}}>
        {tab==="tickets" ? <Ticket color={colors.accent}/> : <Receipt color={colors.accent}/>}
        <Text style={s.strong}>{copy(empty)}</Text><Text style={s.detail}>{copy(empty+"Hint")}</Text>
      </View> : <View style={s.panel}>
        {tab==="tickets" ? tickets.data?.map((item,index)=>
          <Pressable key={item.id} accessibilityRole="button" testID={"purchase-ticket-"+item.id}
            onPress={()=>setTicket(item)} style={[s.row,index>0 && s.separator]}>
            <View style={s.flex}>
              <Text style={s.strong}>{item.eventTitle}</Text>
              <Text style={s.detail}>{[formatDate(item.startTime,language),item.locationName,item.ticketTypeName].filter(Boolean).join(" · ")}</Text>
            </View>
            <Text style={s.strong}>{copy("purchases."+ticketStatus(item))}</Text>
          </Pressable>) : orders.data?.map((item,index)=>
          <Pressable key={item.id} accessibilityRole="button" testID={"order-"+item.id}
            onPress={()=>setOrderId(item.id)} style={[s.row,index>0 && s.separator]}>
            <View style={s.flex}>
              <Text style={s.strong}>{item.eventTitle} · {item.id}</Text>
              <Text style={s.detail}>{formatDate(item.createdAt,language)} · {copy(orderStatusKey(item.status))}</Text>
            </View>
            <Text style={s.strong}>{formatRon(orderTotalBani(item)/100)}</Text>
          </Pressable>)}
      </View>}
    {ticket && <TicketSheet tickets={(tickets.data ?? []).filter(item => item.eventId === ticket.eventId)}
      preferUnused={false} initialId={ticket.id} onClose={()=>setTicket(null)} />}
    {order && detail && <AppModal open onClose={()=>setOrderId(undefined)} title={order.eventTitle}>
      <Text style={s.detail}>{order.locationName}</Text>
      <Text selectable style={s.detail}>{copy("profileWallet.orderId")} · {order.id}</Text>
      <View style={s.panel}>
        {[
          [copy("dashboardNav.orderedOn"),formatDate(order.createdAt,language,false,{year:true})],
          [copy("dashboardNav.ticketValue"),detail.base === undefined ? undefined : formatRon(detail.base / 100)],
          [copy("dashboardNav.feePaid"),detail.fee === undefined ? undefined : formatRon(detail.fee / 100)],
          [copy(detail.totalLabel),formatRon(detail.total / 100)],
          [copy(orderStatusKey(order.status)),order.refundedAmountBani > 0 ? order.status === "refunded" ? formatRon(order.refundedAmountBani / 100) : copy("orders.refundedAmount", {amount:formatRon(order.refundedAmountBani / 100)}) : ""],
        ].map(([label,value],index)=>value===undefined ? null : <View key={label} style={[s.line,index>0 && s.separator]}>
          <Text style={s.strong}>{label}</Text><Text style={s.strong}>{value}</Text>
        </View>)}
      </View>
      {detail.documents.map(doc=>doc.href
        ? <Action key={doc.label} secondary icon={Receipt} title={copy(doc.label)} onPress={()=>void link.open(doc.href!)}/>
        : <Text key={doc.label} style={s.detail}>{copy(doc.label)} · {copy(doc.status)}</Text>)}
      {link.error && <Feedback compact title={copy("feedback.actionFailed")}/> }
    </AppModal>}
  </>;
}

const purchaseStyles=StyleSheet.create({
  strong:{color:colors.text,fontSize:14,fontWeight:"600",flexShrink:1},
  detail:{color:colors.muted,fontSize:13,lineHeight:19},
  panel:{borderRadius:20,borderCurve:"continuous",backgroundColor:colors.surface,paddingHorizontal:14,borderWidth:1,borderColor:colors.line},
  flex:{flex:1,gap:4},
  row:{flexDirection:"row",alignItems:"center",minHeight:70,paddingVertical:12,gap:12},
  line:{flexDirection:"row",flexWrap:"wrap",justifyContent:"space-between",paddingVertical:12,gap:8},
  separator:{borderTopWidth:1,borderColor:colors.line},
});
