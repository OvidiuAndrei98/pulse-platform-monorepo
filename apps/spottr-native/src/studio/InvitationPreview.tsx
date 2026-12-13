import React, { useRef } from "react";
import { View } from "react-native";
import QRCode from "react-native-qrcode-svg";
import type { components } from "@packages/api-client/schema";
import { useAuth } from "../auth/AuthProvider";
import { usePreferences } from "../usePreferences";
import { AppSheet } from "../ui/AppSheet";
import { AppSheetScrollView } from "../ui/AppSheetScrollView";
import { Text } from "../ui/Text";
import { exportTicket } from "../profile/exportTicket";
import { Action, Heading, s, useAction } from "../dashboard/common";
import type { DashboardEvent } from "../dashboard/data";

type S = components["schemas"];

export function InvitationPreview({
  event,
  invitation,
  onClose,
}: {
  event: DashboardEvent;
  invitation: S["InvitationTicketResponse"];
  onClose: () => void;
}) {
  const { copy, language } = usePreferences(),
    { controller } = useAuth('account'),
    action = useAction(),
    qr = useRef<{
      toDataURL: (callback: (data: string) => void) => void;
    } | null>(null);
  const download = () =>
    void action.run(async () => {
      const token = controller.getToken();
      const data = await new Promise<string>((resolve, reject) => {
        if (!qr.current) return reject(new Error("QR not ready"));
        const timeout = setTimeout(() => reject(new Error("QR timeout")), 5000);
        qr.current.toDataURL((value) => {
          clearTimeout(timeout);
          resolve(value);
        });
      });
      await exportTicket(
        {
          id: invitation.id,
          eventTitle: event.title,
          ticketTypeName: invitation.ticketType ?? invitation.label,
          validationHash: invitation.validationHash,
          startTime: event.startTime,
          locationName: event.locationName,
          ticketPriceBani: 0,
          ticketingFeeBani: 0,
          paidTotalBani: 0,
        },
        `data:image/png;base64,${data}`,
        copy,
        language,
        () => controller.getToken() === token,
      );
    });
  return (
    <AppSheet
      open
      onClose={onClose}
      height={0.8}
      label={copy("invitations.title")}
    >
      <AppSheetScrollView
        contentContainerStyle={{ padding: 24, gap: 20, alignItems: "center" }}
      >
        <Heading title={event.title} subtitle={invitation.label} />
        <View
          style={{
            padding: 20,
            backgroundColor: "white",
            borderRadius: 24,
            opacity: invitation.status === "revoked" ? 0.3 : 1,
          }}
        >
          <QRCode
            value={invitation.validationHash}
            size={210}
            getRef={(value) => {
              qr.current = value;
            }}
          />
        </View>
        <Text style={s.muted}>{invitation.id}</Text>
        <Text style={s.badge}>
          {copy("invitations.status." + invitation.status)}
        </Text>
        {action.feedback}
        <Action
          title={copy("invitations.downloadPdf")}
          disabled={action.busy || invitation.status !== "active"}
          onPress={download}
        />
      </AppSheetScrollView>
    </AppSheet>
  );
}
