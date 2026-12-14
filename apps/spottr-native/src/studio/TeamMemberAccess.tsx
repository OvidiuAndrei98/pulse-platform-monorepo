import React, { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { CalendarDays, ScanLine, Shirt } from "lucide-react-native";
import { desktopCopy, teamMemberAccess, type Assignment } from "@packages/app-core/studio/desktopEvent";
import { ActionButton } from "../ui/ActionButton";
import { AppModal } from "../ui/AppModal";
import { Text } from "../ui/Text";
import { colors, tokens } from "../ui/theme";
import { useFlowText } from "./FlowControls";
import { useFlowLayout } from "./flowTheme";

type Props = {
  id: string;
  eventTitle: string;
  rows: Assignment[];
  partial: boolean;
  busy: boolean;
  error: boolean;
  onClose(): void;
  onRevoke(item: Assignment): void;
};

export function TeamMemberAccess({ id, eventTitle, rows, partial, busy, error, onClose, onRevoke }: Props) {
  const { t, language } = useFlowText();
  const { narrow } = useFlowLayout();
  const [selected, select] = useState<Assignment>();
  const member = teamMemberAccess(rows, id, selected);
  const pending = member?.pending;
  const title = pending
    ? t("memberConfirm", { role: t(pending.title) })
    : desktopCopy(language === "ro").eventAccess;
  return (
    <AppModal open presentation="sheet" title={title} dismissible={!busy} onClose={onClose}>
      <View testID="team-access" style={s.body}>
        {!member || (selected && !pending) ? (
          <Text style={s.note}>{t("memberUnavailable")}</Text>
        ) : (
          <>
            <View style={s.row}>
              <View style={s.avatar}>
                <Text accessible={false} style={s.initials}>{member.initials}</Text>
              </View>
              <View style={s.content}>
                <Text style={s.name}>{member.name}</Text>
                <View style={s.event}>
                  <CalendarDays size={15} color={colors.muted} />
                  <Text style={[s.note, { flex: 1 }]}>{eventTitle}</Text>
                </View>
              </View>
            </View>
            <View style={[s.roles, narrow && { paddingHorizontal: 10 }]}>
              {(pending ? [pending] : member.roles).map(({ item, title, subtitle }, index) => {
                const Icon = item.role === "entry" ? ScanLine : Shirt;
                return (
                  <View key={item.role} style={[s.row, s.role, index > 0 && s.separator, narrow && { gap: 8 }]}>
                    <View style={s.icon}><Icon size={20} color={colors.text} /></View>
                    <View style={s.content}>
                      <Text style={s.label}>{t(title)}</Text>
                      <Text style={s.subtitle}>{t(subtitle)}</Text>
                    </View>
                    {!pending && (
                      <Pressable
                        disabled={busy}
                        testID={"team-revoke-" + item.role}
                        accessibilityRole="button"
                        accessibilityLabel={t("memberRevoke") + " · " + t(title)}
                        onPress={() => select(item)}
                        style={({ pressed }) => [s.revoke, pressed && s.pressed]}
                      >
                        <Text style={s.revokeText}>{t("memberRevoke")}</Text>
                      </Pressable>
                    )}
                  </View>
                );
              })}
            </View>
            {partial && <Text style={s.note}>{t("memberPartial")}</Text>}
            {pending && (
              <>
                <Text accessibilityLiveRegion="polite" style={s.note}>
                  {member.roles.length > 1 ? t("memberOtherRoles") : t("teamRoleOnly")}
                </Text>
                {error && <Text accessibilityLiveRegion="polite" style={s.error}>{t("teamFailure")}</Text>}
                <View style={[s.actions, narrow && { flexDirection: "column" }]}>
                  <ActionButton tone="secondary" disabled={busy} testID="team-access-cancel"
                    title={t("teamCancel")} style={!narrow && { flex: 1 }} onPress={onClose} />
                  <ActionButton busy={busy} testID="flow-team-memberRemove" title={t("memberRemove")}
                    style={!narrow && { flex: 1.5 }} onPress={() => onRevoke(pending.item)} />
                </View>
              </>
            )}
          </>
        )}
      </View>
    </AppModal>
  );
}

const s = StyleSheet.create({
  body: { gap: 20 },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  content: { flex: 1, minWidth: 0, gap: 3 },
  avatar: {
    width: 50, height: 50, borderRadius: 25, backgroundColor: "#42202e",
    justifyContent: "center", alignItems: "center",
  },
  initials: { fontWeight: "700", fontSize: 17, color: "#ffb6ca" },
  name: { fontSize: 18, fontWeight: "600", lineHeight: 23, letterSpacing: -0.35, color: colors.text },
  event: { flexDirection: "row", gap: 6, alignItems: "center" },
  note: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  roles: {
    backgroundColor: colors.surface, borderRadius: tokens.radius.surface, paddingHorizontal: 14,
    borderWidth: 1, borderColor: "#ffffff12",
  },
  role: { paddingVertical: 14 },
  separator: { borderTopWidth: 1, borderTopColor: "#ffffff1c" },
  icon: {
    width: 36, height: 36, borderRadius: 11, backgroundColor: "#ffffff0f",
    alignItems: "center", justifyContent: "center",
  },
  label: { fontSize: 15, lineHeight: 20, fontWeight: "600", color: colors.text },
  subtitle: { fontSize: 13, lineHeight: 19, color: colors.muted },
  revoke: { minHeight: 44, justifyContent: "center", paddingHorizontal: 10, marginRight: -6, borderRadius: 22 },
  revokeText: { color: colors.danger, fontSize: 14, fontWeight: "600" },
  pressed: { backgroundColor: tokens.colors.dangerSurface },
  actions: { flexDirection: "row", gap: 10 },
  error: { color: colors.danger, fontSize: 14, lineHeight: 20 },
});
