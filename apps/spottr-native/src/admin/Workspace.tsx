import React, { useEffect, useMemo, useReducer, useState } from "react";
import {
  Modal,
  View,
  ScrollView,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Text } from "../ui/Text";
import { FormInput } from "../ui/FormInput";
import { colors } from "../ui/theme";
import { adminSection } from "@packages/app-core/admin/navigation";
import {
  actions,
  fields,
  filters,
  links,
  label,
  ConsoleModel,
  formatValue,
  rowTitle,
  captions,
  urgent,
  type Access,
  type Go,
  type Transport,
  type Filter,
  type Field,
} from "@packages/app-core/admin/console";
import { exportReport } from "./exportClientErrors";
import { Button } from "./ConsoleButton";
type Props = {
  user: string;
  api: Transport;
  access: Access;
  ro: boolean;
  section: string;
  id?: string;
  go: Go;
};
function Input({
  field,
  value,
  set,
  ro,
  all = false,
}: {
  field: Field;
  value?: string;
  set: (value: string) => void;
  ro: boolean;
  all?: boolean;
}) {
  const { key, choices } = field;
  return (
    <View style={{ gap: 6 }}>
      <Text style={s.text}>{label(key, ro)}</Text>
      {choices ? (
        <View style={s.flex}>
          {(all ? ["", ...choices] : choices).map((v) => (
            <Button
              key={v}
              title={label(v || "all", ro)}
              active={v === (value || "")}
              press={() => set(v)}
            />
          ))}
        </View>
      ) : (
        <FormInput
          accessibilityLabel={label(key, ro)}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="off"
          maxLength={300}
          value={value || ""}
          onChangeText={set}
        />
      )}
    </View>
  );
}
export function Workspace({ user, api, access, ro, section, id, go }: Props) {
  const [, render] = useReducer((v) => v + 1, 0);
  const m = useMemo(
    () => new ConsoleModel(api, access, user, render, { view: section, id }, () => (globalThis as {navigator?:{onLine?:boolean}}).navigator?.onLine===false),
    [access, user, section, id, api],
  );
  const [query, update] = useState<Filter>(m.state),
    [filtering, filter] = useState(false);
  const t = (key: string) => label(key, ro),
    f = m.state,
    d = m.data,
    c = m.command;
  const filterFields = id ? [] : filters(section);
  useEffect(() => {
    if (section !== "search") void m.send();
    const timer = setInterval(() => render(), 30000);
    return () => {
      clearInterval(timer);
      m.dispose();
    };
  }, [m, section]);
  function close() {
    if (!m.busy) {
      filter(false);
      m.change();
    }
  }
  return (
    <>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={s.list}
      >
        <View style={s.flex}>
          {!!filterFields.length && (
            <Button
              title={t("filter")}
              press={() => filter(true)}
              disabled={m.busy}
            />
          )}
          {section === "reports" && access.permissions.includes("export") && (
            <Button
              title={t("export")}
              disabled={!m.canWrite}
              press={() => void m.send(undefined, exportReport)}
            />
          )}
          {section !== "search" && (
            <Button
              title={t("refresh")}
              disabled={m.busy}
              press={() => void m.send()}
            />
          )}
        </View>
        {section === "search" && (
          <>
            <FormInput
              accessibilityLabel={t("lookup")}
              placeholder={t("lookup")}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="off"
              maxLength={150}
              value={query.term || ""}
              onChangeText={(v) => update({ ...query, term: v })}
            />
            <Button
              title={t("search")}
              active
              disabled={m.busy || !query.term?.trim()}
              press={() => m.filter({ term: query.term?.trim() })}
            />
          </>
        )}
        {d && (
          <Text style={s.sub}>
            {t("checked")} · {formatValue("", d.checkedAt, ro)} ·
            Europe/Bucharest
          </Text>
        )}
        {!!m.error && (
          <Text accessibilityRole="alert" style={s.warn}>
            {t(m.error)}
          </Text>
        )}
        {m.busy && <Text style={s.sub}>{t("loading")}</Text>}
        {!!m.notice && <Text style={s.text}>{t(m.notice)}</Text>}
        {d && !m.fresh && <Text style={s.warn}>{t("stale")}</Text>}
        {d?.heartbeat && (
          <Text style={s.sub}>
            {t("heartbeat")} · {formatValue("", d.heartbeat, ro)}
          </Text>
        )}
        {d?.unavailable?.map((v) => (
          <Text key={v} style={s.sub}>
            {t(v)}
          </Text>
        ))}
        {d && !d.rows.length && !m.busy && (
          <Text style={s.sub}>{t("empty")}</Text>
        )}
        {d?.rows.map((r, i) => (
          <View key={r.kind + r.id + i} style={{ gap: 8 }}>
            {d.rows[i - 1]?.kind !== r.kind && (
              <Text accessibilityRole="header" style={s.sub}>
                {t(r.kind === "event" ? "events" : r.kind)}
              </Text>
            )}
            <View style={[s.row, urgent(r) && s.urgent]}>
              <Text style={s.title}>{rowTitle(r, ro)}</Text>
              <Text style={s.sub}>{captions(r, ro)}</Text>
              {r.facts?.map((v, i) => (
                <View style={s.pair} key={i}>
                  <Text style={[s.sub, { flex: 1 }]}>{t(v.key)}</Text>
                  <Text
                    selectable
                    style={[s.text, { flex: 1.35, textAlign: "right" }]}
                  >
                    {formatValue(v.key, v.value, ro)}
                  </Text>
                </View>
              ))}
              <View style={s.flex}>
                {actions(r, m.access, m.user).map((a) => (
                  <Button
                    key={a}
                    title={t(a)}
                    disabled={!m.canWrite}
                    active={a === "claim"}
                    press={() => m.start(r, a)}
                  />
                ))}
                {links(r, access).map((l) => (
                  <Button
                    key={l.section}
                    title={t(l.section) + " ↗"}
                    press={() => go(adminSection(l.section), l.id)}
                  />
                ))}
              </View>
            </View>
          </View>
        ))}
        {((f.page || 0) > 0 || d?.more) && (
          <View style={s.flex}>
            <Button
              title={t("previous")}
              disabled={m.busy || !f.page}
              press={() => m.filter({ page: (f.page || 0) - 1 })}
            />
            <Text style={s.text}>{(f.page || 0) + 1}</Text>
            <Button
              title={t("moreResults")}
              disabled={m.busy || !d?.more}
              press={() => m.filter({ page: (f.page || 0) + 1 })}
            />
          </View>
        )}
      </ScrollView>
      <Modal
        visible={filtering || !!c}
        onRequestClose={close}
        presentationStyle={filtering ? "pageSheet" : "fullScreen"}
      >
        <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : undefined}
            style={{ flex: 1 }}
          >
            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={s.list}
            >
              <Text style={s.title}>{t(c?.action || "filter")}</Text>
              {c ? (
                <>
                  <Text style={s.sub}>
                    {t(access.environment)} · {c.id}
                  </Text>
                  {m.preview && (
                    <>
                      <Text style={s.title}>
                        {rowTitle(m.preview, ro)} · {t(m.preview.state)}
                      </Text>
                      {m.preview.facts?.map((v) => (
                        <Text key={v.key} style={s.text}>
                          {t(v.key)} · {formatValue(v.key, v.value, ro)}
                        </Text>
                      ))}
                    </>
                  )}
                  {fields(c, m.access).map((field) => (
                    <Input
                      field={field}
                      key={field.key}
                      value={String(
                        c.options?.[field.key] ??
                          (c[field.key as keyof typeof c] || ""),
                      )}
                      set={(v) =>
                        m.change(
                          ["value", "reason", "until"].includes(field.key)
                            ? { ...c, [field.key]: v }
                            : {
                                ...c,
                                options: { ...c.options, [field.key]: v },
                              },
                        )
                      }
                      ro={ro}
                    />
                  ))}
                </>
              ) : (
                filterFields.map((field) => (
                  <Input
                    field={field}
                    key={field.key}
                    value={String(query[field.key as keyof Filter] || "")}
                    set={(v) => update({ ...query, [field.key]: v })}
                    ro={ro}
                    all
                  />
                ))
              )}
            </ScrollView>
            <View style={[s.flex, { padding: 16 }]}>
              <Button title={t("cancel")} disabled={m.busy} press={close} />
              <Button
                title={t(
                  c
                    ? c.action === "preview"
                      ? "preview"
                      : "confirm"
                    : "apply",
                )}
                disabled={c ? !m.canWrite : m.busy}
                active
                press={() => {
                  if (c) void m.send(c);
                  else {
                    filter(false);
                    m.filter({ ...query, page: 0 });
                  }
                }}
              />
            </View>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    </>
  );
}
const s = StyleSheet.create({
  list: {
    padding: 18,
    gap: 12,
    maxWidth: 940,
    width: "100%",
    alignSelf: "center",
  },
  flex: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
  },
  pair: { flexDirection: "row", gap: 10 },
  text: { color: colors.text, fontSize: 14 },
  warn: { color: colors.danger },
  sub: { color: colors.muted, fontSize: 13, lineHeight: 19 },
  title: { color: colors.text, fontWeight: "700", fontSize: 18 },
  row: {
    gap: 10,
    borderTopWidth: 1,
    borderColor: colors.line,
    paddingVertical: 14,
  },
  urgent: {
    borderWidth: 1,
    borderRadius: 14,
    borderColor: colors.accent,
    padding: 14,
    backgroundColor: "#ff004410",
  },
});
