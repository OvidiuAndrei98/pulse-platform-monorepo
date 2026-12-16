import React from "react";
import { View } from "react-native";
import { useAuth } from "../auth/AuthProvider";
import { Company } from "../dashboard/DashboardCompany";
import { OrganizerAgreement } from "../dashboard/OrganizerDocuments";
import { StripeConnectGuide } from "./StripeConnectGuide";
import { StripeAccountPanel } from "../dashboard/StripeAccountPanel";
import { useStudioBack, StudioBackBoundary } from "../dashboard/StudioBack";
import { FormScrollView } from "../ui/KeyboardForms";
import { Text } from "../ui/Text";
import { SettingsBack } from "./SettingsBack";
import { useFlowText } from "./FlowControls";
import { useStudioProfile } from "./FlowProfile";
import { flowColors as c, useFlowLayout } from "./flowTheme";

type Page = "company" | "agreement" | "stripe-info" | "stripe";

export function StudioService({ page, active, returning, exit, open, home, signIn }: {
  page: Page;
  active: boolean;
  returning?: boolean;
  exit(): void;
  open(page: Page): void;
  home(): void;
  signIn?(): void;
}) {
  const { user } = useAuth("account");
  const { pad, top, inset, wide } = useFlowLayout();
  const { t } = useFlowText();
  const stripePage = page === "stripe" || page === "stripe-info";
  const profile = useStudioProfile(active && page !== "stripe-info");
  const back = useStudioBack(active, exit);
  const organizer = user?.role === "admin" || user?.role === "organizer";
  const common = {
    loading: organizer && profile.isPending,
    error: profile.isError,
    profile: profile.isError ? undefined : profile.data ?? undefined,
    onRetry: () => void profile.refetch(),
    onAgreement: () => open("agreement"),
    onCompany: () => open("company"),
  };
  return (
    <StudioBackBoundary enabled={active} {...back}>
      <View testID={"flow-service-" + page} style={{ flex: 1, backgroundColor: c.bg, paddingTop: top }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: pad,
          ...(stripePage && { width: "100%", maxWidth: 1032, alignSelf: "center" }) }}>
          <SettingsBack onPress={back.back} />
          {stripePage && <Text accessibilityRole="header" style={{ color: c.ink, fontSize: wide ? 30 : 23, letterSpacing: -.8, fontWeight: "700", flex: 1 }}>{page === "stripe" ? t("ledger.stripe") : "Stripe Connect"}</Text>}
        </View>
        <FormScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
          contentContainerStyle={{ width: "100%", maxWidth: stripePage ? 1032 : 760, alignSelf: "center", padding: pad, paddingBottom: inset + 24, gap: 18 }}>
          {page === "agreement" ? (
            <OrganizerAgreement {...common} signedIn={!!user} onSignIn={signIn} onAccepted={exit}
              onCompany={organizer ? common.onCompany : undefined} onHome={home} />
          ) : page === "stripe-info" ? (
            <StripeConnectGuide onAgreement={common.onAgreement} />
          ) : organizer && page === "company" ? (
            <Company {...common} />
          ) : organizer && page === "stripe" ? (
            <StripeAccountPanel {...common} returning={returning} onStripeInfo={() => open("stripe-info")} />
          ) : null}
        </FormScrollView>
      </View>
    </StudioBackBoundary>
  );
}
