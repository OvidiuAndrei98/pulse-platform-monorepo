import React from "react";
import { StyleSheet, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { mobileSummaryPhase } from "@packages/app-core/studio/liveSummary";
import { studioEdition } from "@packages/app-core/studio/flow";
import type { StudioOperations } from "@packages/app-core/studio/operations";
import { useAuth } from "../auth/AuthProvider";
import { dashboardApi } from "../dashboard/common";
import { StudioBackBoundary, useStudioBack } from "../dashboard/StudioBack";
import { useEventClock } from "../data/useEventClock";
import { Loading } from "../ui/common";
import { MotionPressable } from "../ui/MotionPressable";
import { Text } from "../ui/Text";
import { PhoneEvent } from "./PhoneEvent";
import { DesktopEvent } from "./DesktopEvent";
import { FlowBack, useFlowText } from "./FlowControls";
import type { ManageProps } from "./FlowManage";
import { flowColors as c, useFlowLayout } from "./flowTheme";
import { accessLost, useOperations } from "./useOperations";
import { useStudioDesktop } from "./useStudioDesktop";

export type EditionProps = Pick<ManageProps, "event" | "active" | "exit" | "prepared"> & {
  workspace: ManageProps;
  state: ReturnType<typeof studioEdition>;
  now: number;
  data?: StudioOperations;
  retry?(): void;
  refreshOperations?(): void;
};

export function FlowEdition(props: ManageProps) {
  const desktop = useStudioDesktop();
  const Scene = desktop ? DesktopEvent : PhoneEvent;
  const { event, active = true, exit } = props;
  const { user } = useAuth("account");
  const { t } = useFlowText();
  const { pad, top } = useFlowLayout();
  const now = useEventClock(event);
  const state = studioEdition(event, now);
  const owner = user?.id === event.organizerId && (user?.role === "organizer" || user?.role === "admin");
  const query = useOperations(event.id, active && owner, state.live, state.live && state.internal ? "summary" : undefined,
    desktop ? undefined : mobileSummaryPhase(state));
  // A missing statistics route does not establish access to the event itself.
  // Confirm it with the authenticated detail endpoint before showing a fallback.
  const check = useQuery({
    queryKey: ["studio-event-access", user?.id, user?.role, event.id],
    enabled: active && owner && query.missing,
    retry: false, gcTime: 0, refetchOnMount: "always",
    queryFn: async ({ signal }) => {
      const verified = await dashboardApi.event(event.id, signal);
      if (!verified?.id || !verified.organizerId) throw new Error("INVALID_STUDIO_EDITION");
      return verified;
    },
  });
  const back = useStudioBack(active, exit);
  const data = query.data?.eventId === event.id ? query.data : undefined;
  const verify = owner && query.missing;
  const denied = !owner || query.denied || (verify && (accessLost(check.error) ||
    !!check.data && (check.data.organizerId !== user?.id || check.data.id !== event.id)));
  return <StudioBackBoundary {...back} enabled={active}>
    <View key={event.id} style={{ flex: 1, backgroundColor: "#09090B" }}>
      {verify && check.isPending ? <Loading /> :
      verify && check.isError && !denied ? <View style={{ padding: pad, paddingTop: top, gap: 18 }}>
        <FlowBack onPress={exit} />
        <MotionPressable accessibilityRole="button" onPress={() => void check.refetch()}>
          <Text style={s.note}>{t("loadError")} · {t("retry")}</Text>
        </MotionPressable>
      </View> : denied ? <View testID="flow-edition-denied" style={{ padding: pad, paddingTop: top, gap: 18 }}>
        <FlowBack onPress={exit} /><Text style={s.note}>{t("edition.denied")}</Text>
      </View> : <Scene workspace={props} active={active} exit={exit} prepared={props.prepared}
        event={verify && check.data ? check.data : event} data={data}
        state={verify && check.data ? studioEdition(check.data, now) : state} now={now}
        refreshOperations={() => void query.refetch()}
        retry={query.isError ? () => void query.refetch() : undefined} />}
    </View>
  </StudioBackBoundary>;
}

const s = StyleSheet.create({
  note: { color: c.muted, fontSize: 14, lineHeight: 19 },
});
