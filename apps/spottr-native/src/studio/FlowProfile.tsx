import React, { useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, View } from "react-native";
import { Check, ChevronRight, FileText, MonitorSmartphone, ReceiptText, Settings2, ShieldCheck, type LucideIcon } from "lucide-react-native";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../auth/AuthProvider";
import { Company } from "../dashboard/DashboardCompany";
import { OrganizerAgreement } from "../dashboard/OrganizerDocuments";
import { StudioBackBoundary, useStudioBack } from "../dashboard/StudioBack";
import { dashboardApi } from "../dashboard/common";
import { AGREEMENT_VERSION } from "../dashboard/data";
import { ApiError } from "../data/http";
import { AppModal } from "../ui/AppModal";
import { MotionPressable } from "../ui/MotionPressable";
import { Text } from "../ui/Text";
import { Feedback } from "../ui/common";
import { usePreferences } from "../usePreferences";
import { FlowBack, useFlowText } from "./FlowControls";
import { HubNavigation } from "./FlowHub";
import { AccountActions, EditPublicProfile, ProfileAvatar } from "./FlowProfileActions";
import { flowColors as c, useFlowLayout } from "./flowTheme";
import { accessLost } from "./useOperations";

type Props = {
  account: string;
  active?: boolean;
  dock?: React.ReactNode;
  open(page: "profile" | "purchases" | "promotions" | "finance" | "invoicing"): void;
  exit(): void;
  overview?(): void;
  close(): void;
  admin?(): void;
};
type Panel = "edit" | "company" | "agreement" | "companyAgreement" | "devices" | "actions";
type Item = { key: string; icon: LucideIcon; title: string; value?: string; verified?: boolean; loading?: boolean; onPress(): void };

function Rows({ items }: { items: Item[] }) {
  const { desktop, wide } = useFlowLayout();
  const height = items.length === 3 ? desktop ? 220 : wide ? 190 : 219 : wide && !desktop ? 124 : 144;
  return <View style={[s.card, { borderRadius: wide ? 22 : 18 }]}>
    {items.map(({ key, icon: Icon, title, value, verified, loading, onPress }, i) =>
      <MotionPressable key={key} accessibilityRole="button" onPress={onPress} testID={"flow-profile-" + key}
        style={[s.line, { gap: 14, paddingHorizontal: 15 }]}>
        <Icon size={21} color={c.pink} strokeWidth={1.8} />
        <View style={[s.line, s.row, { borderTopWidth: i ? 1 : 0, minHeight: (height - 2) / items.length }]}>
          <Text style={[s.label, wide && { fontSize: 17, lineHeight: 22 }]}>{title}</Text>
          {loading ? <ActivityIndicator size="small" color={c.muted} /> : !!value &&
            <Text style={[s.value, wide && { fontSize: 15, lineHeight: 20 }, verified && { color: c.green }]}>{value}</Text>}
          <ChevronRight color="#878795" size={16} />
        </View>
      </MotionPressable>)}
  </View>;
}

export function FlowProfile({ account, dock, exit, overview, close, admin, open, active = true }: Props) {
  const { user } = useAuth("account");
  const { t } = useFlowText();
  const { copy } = usePreferences("copy");
  const { wide, desktop, width, pad, top, bottom, inset } = useFlowLayout();
  const [panel, show] = useState<Panel>();
  const dismiss = () => show(panel === "companyAgreement" ? "company" : undefined);
  const back = useStudioBack(!panel, exit);
  const organizer = user?.role === "admin" || user?.role === "organizer";
  const id = user?.id;
  const profile = useQuery({
    queryKey: ["dashboard", id, "/dashboard/organizer/profile/" + id],
    enabled: active && organizer && !!id,
    retry: (count, error) => !accessLost(error) && count < 1,
    queryFn: async ({ signal }) => {
      try {
        const result = await dashboardApi.profile(id!, signal);
        if (result.userId !== id) throw new Error("WRONG_STUDIO_ACCOUNT");
        return result;
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      }
    },
  });
  if (!organizer || !user) return null;
  const record = profile.isError || profile.data?.userId !== user.id ? undefined : profile.data;
  const verified = !!record?.isVerified && record.verificationStatus === "approved";
  const accepted = record?.organizerAgreementVersion === AGREEMENT_VERSION;
  const status = verified ? "verified" : record?.verificationStatus;
  const retry = () => void profile.refetch();
  const common = { profile: record, loading: profile.isPending, error: profile.isError, onRetry: retry };
  const inCompany = panel === "company" || panel === "companyAgreement";
  const agreement = panel === "agreement" || panel === "companyAgreement";
  const label = (name: string) => t("profileSettings." + name);
  const organization: Item[] = [
    { key: "company", title: label("company"), icon: FileText, verified, loading: profile.isPending,
      value: status && status !== "approved" ? label(status) : undefined, onPress: () => show("company") },
    { key: "agreement", title: label("agreement"), icon: ShieldCheck, loading: profile.isPending,
      value: accepted ? label("accepted") : undefined, onPress: () => show("agreement") },
    { key: "invoicing", title: t("hub.invoicing"), icon: ReceiptText, onPress: () => open("invoicing") },
  ];
  const personal: Item[] = [
    { key: "devices", title: label("devices"), icon: MonitorSmartphone, value: label("device"), onPress: () => show("devices") },
    { key: "actions", title: t("hub.actions"), icon: Settings2, onPress: () => show("actions") },
  ];
  const heading = [s.section, wide && { fontSize: 22, lineHeight: 28 }];
  const offset = wide && !desktop ? Math.max(top - 6, 8) : top;
  const adminAction = user.role === "admin" ? admin : undefined;
  return <StudioBackBoundary {...back} enabled={!panel}>
    <View testID="flow-profile" style={{ flex: 1 }}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{
        paddingHorizontal: pad, paddingTop: offset, paddingBottom: wide ? bottom : inset + 5,
      }}>
        <View style={{ flexDirection: "row", gap: desktop ? 37 : 26 }}>
          {wide && <View style={{ width: Math.min(desktop ? 378 : 328, width * .31) }}>
            <HubNavigation current="profile" profileLayout close={exit} overview={overview ?? exit} account={account}
              admin={adminAction} open={page => page === "profile" ? show("edit") : open(page)} />
          </View>}
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={[s.line, { gap: 9, paddingTop: wide ? 0 : 3 }]}>
              {!wide && <FlowBack onPress={exit} />}
              <View style={{ flex: 1, gap: wide ? 4 : 2 }}>
                <Text accessibilityRole="header" style={[s.title, wide && {
                  fontSize: desktop ? 37 : 33, lineHeight: 47, letterSpacing: desktop ? -1.6 : -1.42,
                }]}>{t("hub.profile")}</Text>
                <Text style={[s.subtitle, wide && { fontSize: 15.5, lineHeight: 20 }]}>{t("organizer")}</Text>
              </View>
            </View>
            <MotionPressable accessibilityRole="button" testID="flow-profile-edit" onPress={() => show("edit")}
              style={[s.line, { marginTop: wide ? 29 : 27, gap: 17 }]}>
              <ProfileAvatar account={account} uri={user.avatarUrl} />
              <View style={{ flex: 1, gap: 5 }}>
                <Text style={[s.name, wide && { fontSize: 25, lineHeight: 31 }]}>{account}</Text>
                <Text style={s.edit}>{label("edit")}</Text>
              </View>
              <ChevronRight size={16} color="#878795" style={{ marginRight: 8 }} />
            </MotionPressable>
            <Text accessibilityRole="header" style={[...heading, { marginTop: wide && !desktop ? 33 : 51,
              marginBottom: desktop ? 24 : wide ? 18 : 27 }]}>{label("organization")}</Text>
            <Rows items={organization} />
            {profile.isError && <Feedback compact title={copy("feedback.loadFailed")} retry={retry} />}
            <Text accessibilityRole="header" style={[...heading, { marginTop: wide && !desktop ? 29 : 35,
              marginBottom: desktop ? 18 : wide ? 13 : 23 }]}>{label("account")}</Text>
            <Rows items={personal} />
            <MotionPressable testID="flow-profile-done" accessibilityRole="button" onPress={exit} style={[s.line, s.done]}>
              <Check color={c.ink} size={19} /><Text style={s.doneText}>{label("done")}</Text>
            </MotionPressable>
          </View>
        </View>
      </ScrollView>
      {wide && dock}
      {panel === "edit" && <EditPublicProfile key={user.id} dismiss={dismiss} />}
      {(panel === "actions" || panel === "devices") && <AccountActions key={user.id} devices={panel === "devices"}
        dismiss={dismiss} close={close} admin={adminAction} />}
      {(inCompany || agreement) && <AppModal key={user.id} open title={label(agreement ? "agreement" : "company")} onClose={dismiss}>
        {inCompany && <View style={{ display: agreement ? "none" : "flex", gap: 14 }}>
          <Company {...common} onAgreement={() => show("companyAgreement")} />
          {!!record?.fiscalAddress && <Text selectable style={s.subtitle}>{record.fiscalAddress}</Text>}
        </View>}
        {agreement && <OrganizerAgreement {...common} onCompany={() => show("company")} onAccepted={dismiss} onHome={close} />}
      </AppModal>}
    </View>
  </StudioBackBoundary>;
}

const s = StyleSheet.create({
  line: { flexDirection: "row", alignItems: "center" },
  title: { color: c.ink, fontSize: 23, lineHeight: 29, fontWeight: "700", letterSpacing: -.99 },
  subtitle: { color: c.muted, fontSize: 13, lineHeight: 17, letterSpacing: -.2 },
  name: { color: c.ink, fontSize: 22, lineHeight: 28, fontWeight: "700", letterSpacing: -.92 },
  edit: { color: c.pink, fontSize: 15, lineHeight: 19, fontWeight: "600", letterSpacing: -.4 },
  section: { color: c.ink, fontSize: 20, lineHeight: 24, fontWeight: "700", letterSpacing: -.85 },
  card: { backgroundColor: c.panel, borderWidth: 1, borderColor: "#FFFFFF0F", borderCurve: "continuous" },
  row: { flex: 1, gap: 9, paddingVertical: 11, borderColor: c.line },
  label: { flex: 1, color: c.ink, fontSize: 15, fontWeight: "600", lineHeight: 19, letterSpacing: -.4 },
  value: { color: c.muted, fontSize: 13, lineHeight: 17, letterSpacing: -.2, maxWidth: "44%", textAlign: "right" },
  done: { justifyContent: "center", marginTop: 18, gap: 8, minHeight: 54, paddingVertical: 10,
    borderRadius: 28, backgroundColor: "#24242A", borderWidth: 1, borderColor: "#FFFFFF14" },
  doneText: { color: c.ink, fontSize: 15.5, lineHeight: 20, fontWeight: "600", letterSpacing: -.4 },
});
