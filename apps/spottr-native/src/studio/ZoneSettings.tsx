import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { ArrowLeft, BriefcaseBusiness, Info, Pencil, Plus, RefreshCw, Shirt, UserPlus, Users } from "lucide-react-native";
import { wardrobeError, wardrobeText } from "@packages/app-core/wardrobe/model";
import { wardrobeDeskText, zoneAvailability } from "@packages/app-core/wardrobe/flow";
import {
  maxZones, placeRange, saveSettingsEdit, settingsCommand, settingsForm, startSettingsEdit,
  type SettingsEdit, type ZoneSettingsProps,
} from "@packages/app-core/wardrobe/settings";
import { Text } from "../ui/Text";
import { ActionButton } from "../ui/ActionButton";
import { FormInput } from "../ui/FormInput";
import { AppModal } from "../ui/AppModal";
import { flowColors as colors, studioScrollProps, useFlowLayout } from "./flowTheme";

export function ZoneSettings(props: ZoneSettingsProps & { initialTeam: boolean }) {
  const { data, ro, busy, loading, store, error, syncError, initialTeam, onBack } = props;
  const [team, setTeam] = useState(initialTeam);
  const [edit, setEdit] = useState<SettingsEdit>();
  const { pad, top, bottom, wide, width } = useFlowLayout();
  const { fontScale } = useWindowDimensions();
  const columns = width >= 1050 * Math.max(fontScale, 1);
  const c = wardrobeText(ro);
  const desk = wardrobeDeskText(ro);
  const limit = !team && data.zones.length >= maxZones;
  const disabled = busy || !!syncError || data.eventEnded;
  const message = error || syncError ? wardrobeError(error ?? syncError, ro) : "";
  const add = <ActionButton testID="settings-add" disabled={disabled || limit}
    icon={team ? <UserPlus size={18} /> : <Plus size={18} />} title={team ? c.addStaff : desk.addZone}
    onPress={() => setEdit(startSettingsEdit(data, team))} />;

  return <ScrollView {...studioScrollProps} testID="zone-settings" contentContainerStyle={[s.page,
    { paddingHorizontal: pad, paddingTop: top, paddingBottom: bottom, gap: wide ? 24 : 16 }]}>
    <View style={s.row}>
      <Pressable accessibilityRole="button" accessibilityLabel={c.back} testID="wardrobe-back-operations" disabled={busy}
        style={s.circle} onPress={onBack}><ArrowLeft size={20} color={colors.ink} /></Pressable>
      <View style={s.content}>
        <Text accessibilityRole="header" style={[s.title, wide && { fontSize: 31 }]}>{c.zoneSettings}</Text>
        <View style={[s.row, {gap: 7}]}><View style={s.dot} /><Text style={[s.note, { flexShrink: 1 }]}>{data.title}</Text></View>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={c.refresh} disabled={loading || busy}
        style={s.circle} onPress={() => void store.refresh(true)}><RefreshCw size={17} color={colors.ink} /></Pressable>
      {wide && add}
    </View>
    {!wide && add}
    <View style={s.tabs}>
      {[false, true].map(isTeam => <Pressable key={String(isTeam)} accessibilityRole="tab"
        aria-selected={isTeam === team} testID={isTeam ? "settings-team" : "settings-zones"}
        disabled={busy} onPress={() => setTeam(isTeam)} style={[s.tab, isTeam === team && s.selectedTab]}>
        <Text style={[s.label, { flexShrink: 1 }, isTeam !== team && s.note]}>{isTeam ? c.team : c.zonesAndItems}</Text>
        <View style={[s.count, isTeam === team && s.tint]}>
          <Text style={[s.note, isTeam === team && s.accent]}>{isTeam ? data.staff.length : data.zones.length}</Text>
        </View>
      </Pressable>)}
    </View>
    {!edit && !!message && <Text accessibilityRole="alert" style={s.error}>{message}</Text>}
    {team ? <View style={s.panel}>
      {!data.staff.length && <View style={[s.row, s.member]}><Users size={24} color={colors.muted}/><Text style={[s.note, {flex: 1}]}>{c.noStaff}</Text></View>}
      {data.staff.map((member, index) => <View key={member.id} style={[s.row, s.member, index > 0 && s.separator]}>
        <View style={s.icon}><Text style={[s.name, s.accent]}>{member.name.slice(0, 1).toUpperCase()}</Text></View>
        <View style={s.content}><Text style={s.name}>{member.name}</Text><Text style={s.note}>{c[member.role]}</Text></View>
        <Pressable accessibilityRole="button" accessibilityLabel={c.remove + " · " + member.name} disabled={disabled}
          style={s.revoke} onPress={() => setEdit({ mode: "remove", member })}><Text style={s.label}>{c.remove}</Text></Pressable>
      </View>)}
    </View> : <>
      <View style={columns ? s.panel : { gap: 12 }}>
        {columns && <View style={[s.row, s.columns]}>
          <Text style={[s.note, s.first]}>{c.zoneName}</Text>
          <Text style={[s.note, s.numbers]}>{c.placesRange}</Text>
          <Text style={[s.note, s.occupancy]}>{desk.occupied}</Text>
          <Text style={[s.note, s.switchColumn]}>{c.newDeposits}</Text><View style={{ width: 44 }} />
        </View>}
        {data.zones.map(zone => {
          const Icon = zone.kind === "bag" ? BriefcaseBusiness : Shirt;
          const availability = zoneAvailability(zone, ro);
          const rename = <Pressable accessibilityRole="button" accessibilityLabel={desk.rename + " · " + zone.name}
            disabled={disabled} style={s.circle} onPress={() => setEdit({ mode: "rename", zone, name: zone.name })}>
            <Pencil size={16} color={colors.ink} />
          </Pressable>;
          return <View key={zone.id} testID="settings-zone" style={columns ? [s.row, s.columns, s.separator] : s.card}>
            <View style={[s.row, columns && s.first]}>
              <View style={s.icon}><Icon size={20} color="#ff4777" /></View>
              <View style={s.content}><Text style={s.name}>{zone.name}</Text><Text style={s.note}>{c[zone.kind]}</Text></View>
              {!columns && rename}
            </View>
            <View style={[s.row, s.between, columns && s.numbers]}>
              {!columns && <Text style={s.note}>{c.placesRange}</Text>}
              <Text style={[s.label, { flexShrink: 1 }]}>{placeRange(zone.prefix, zone.capacity)}</Text>
            </View>
            <View style={columns && s.occupancy}>
              <View style={[s.row, s.between, { flexWrap: "wrap", gap: 6 }]}>
                <Text style={s.label}>{zone.occupied} / {zone.capacity}</Text>
                <Text style={[s.note, { color: availability.color }]}>{availability.label}</Text>
              </View>
              <View style={s.track} accessible accessibilityRole="progressbar" accessibilityLabel={desk.occupied + " · " + zone.name}
                accessibilityValue={{ min: 0, max: zone.capacity, now: zone.occupied }}>
                <View style={[s.fill, {width: `${100 * zone.occupied / zone.capacity}%`}]}/>
              </View>
            </View>
            <Pressable accessibilityRole="switch" aria-checked={zone.enabled} disabled={disabled}
              accessibilityLabel={c.newDeposits + " · " + zone.name} style={[s.row, s.toggle, columns ? s.switchColumn : [s.separator, s.between, {paddingTop: 10}]]}
              onPress={() => void saveSettingsEdit(store, data.eventId, { mode: "toggle", zone }, ro)}>
              {!columns && <Text style={s.note}>{c.newDeposits}</Text>}
              <View style={[s.switch, zone.enabled && s.on]}><View style={s.thumb} /></View>
            </Pressable>
            {columns && rename}
          </View>;
        })}
      </View>
      <View style={[s.row, {alignItems:"flex-start", gap: 8}]}>
        <Info size={16} color={colors.muted}/><Text style={[s.note, {flex: 1}]}>{limit ? c.zoneLimit : c.pauseHint}</Text>
      </View>
    </>}
    {edit && <SettingsDialog {...props} edit={edit} update={setEdit} close={() => setEdit(undefined)} message={message} />}
  </ScrollView>;
}

function SettingsDialog({ edit, update, close, data, store, busy, ro, message, syncError }: ZoneSettingsProps & {
  edit: SettingsEdit; update: (next: SettingsEdit) => void; close: () => void; message: string;
}) {
  const c = wardrobeText(ro);
  const form = settingsForm(edit, ro);
  const check = settingsCommand(data, edit, ro);
  const disabled = !check.command || busy || !!syncError;
  const option = (title: string, selected: boolean, onPress: () => void) =>
    <Pressable key={title} accessibilityRole="radio" aria-checked={selected}
      disabled={busy} style={[s.option, selected && s.selectedOption]} onPress={onPress}><Text style={s.label}>{title}</Text></Pressable>;
  return <AppModal open presentation="sheet" title={form.title} dismissible={!busy} onClose={close}>
    <View style={{ gap: 16 }}>
      <Text style={s.note}>{data.title}</Text>
      {(edit.mode === "add" || edit.mode === "rename") && <View style={s.field}>
        <Text style={s.label}>{c.zoneName}</Text>
        <FormInput inSheet testID="settings-name" maxLength={60} editable={!busy} accessibilityLabel={c.zoneName}
          value={edit.mode === "add" ? edit.zone.name : edit.name}
          onChangeText={name => update(edit.mode === "add" ? { ...edit, zone: { ...edit.zone, name } } : { ...edit, name })} />
      </View>}
      {edit.mode === "add" && <>
        <View style={[s.row, {alignItems: "flex-end"}]}>
          <View style={[s.field, { flex: 1 }]}>
            <Text style={s.label}>{c.prefix}</Text>
            <FormInput inSheet editable={!busy} autoCapitalize="characters" maxLength={8} accessibilityLabel={c.prefix}
              value={edit.zone.prefix} onChangeText={prefix => update({ ...edit, zone: { ...edit.zone, prefix: prefix.toUpperCase() } })} />
          </View>
          <View style={[s.field, { flex: 1.5 }]}>
            <Text style={s.label}>{c.capacity}</Text>
            <FormInput inSheet editable={!busy} keyboardType="number-pad" accessibilityLabel={c.capacity} testID="settings-capacity"
              value={edit.zone.capacity} onChangeText={capacity => update({ ...edit, zone: { ...edit.zone, capacity } })} />
          </View>
        </View>
        <View style={s.field}>
          <Text style={s.label}>{c.kind}</Text>
          <View style={s.choices} accessibilityRole="radiogroup" accessibilityLabel={c.kind}>
            {(["any", "coat", "bag"] as const).map(kind => option(c[kind], edit.zone.kind === kind, () => update({ ...edit, zone: { ...edit.zone, kind } })))}
          </View>
        </View>
        {!!check.command && <Text style={s.name}>{placeRange(edit.zone.prefix.trim(), Number(edit.zone.capacity))}</Text>}
      </>}
      {edit.mode === "invite" && <>
        <View style={s.field}>
          <Text style={s.label}>{c.email}</Text>
          <FormInput inSheet editable={!busy} maxLength={254} keyboardType="email-address" autoCapitalize="none"
            accessibilityLabel={c.email} testID="settings-email" value={edit.email} onChangeText={email => update({ ...edit, email })} />
        </View>
        <View style={s.field}>
          <Text style={s.label}>{c.staffRole}</Text>
          <View style={s.choices} accessibilityRole="radiogroup" accessibilityLabel={c.staffRole}>
            {(["operator", "supervisor"] as const).map(role => option(c[role], role === edit.role, () => update({ ...edit, role })))}
          </View>
        </View>
      </>}
      <Text style={s.note}>{form.hint}</Text>
      {!!(check.error || message) && <Text accessibilityRole="alert" style={s.error}>{check.error || message}</Text>}
      <ActionButton title={form.submit} testID="settings-save" busy={busy} disabled={disabled} onPress={async () => {
        if (!disabled && await saveSettingsEdit(store, data.eventId, edit, ro)) close();
      }} />
    </View>
  </AppModal>;
}

const s = StyleSheet.create({
  page: { width: "100%", alignSelf: "center", maxWidth: 1220 },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  between: { justifyContent: "space-between" },
  content: { flex: 1, gap: 4 },
  title: { color: colors.ink, fontSize: 23, letterSpacing: -1, fontWeight: "700" },
  note: { color: colors.muted, fontSize: 13, lineHeight: 18 },
  name: { color: colors.ink, fontSize: 16, fontWeight: "700" },
  label: { color: colors.ink, fontSize: 14, fontWeight: "600" },
  error: { color: "#ff8c99" },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.pink },
  circle: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: "#ffffff0e" },
  tabs: { flexDirection: "row", gap: 18, borderBottomWidth: 1, borderColor: colors.line },
  tab: { flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1, paddingVertical: 12, borderBottomWidth: 3, borderColor: "transparent" },
  selectedTab: { borderColor: colors.pink },
  count: { paddingVertical: 2, paddingHorizontal: 8, borderRadius: 20, backgroundColor: "#ffffff10" },
  tint: { backgroundColor: "#ff044621" },
  accent: { color: "#ff789e" },
  panel: { backgroundColor: colors.panel, borderRadius: 20 },
  columns: { paddingHorizontal: 22, paddingVertical: 20, gap: 16 },
  first: { flex: 1.2 },
  numbers: { flex: .86 },
  occupancy: { flex: 1.1 },
  switchColumn: { width: 126, textAlign: "center" },
  separator: { borderTopWidth: 1, borderColor: colors.line },
  card: { padding: 16, gap: 16, borderRadius: 18, backgroundColor: colors.panel },
  icon: { width: 44, height: 44, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: "#ff044619" },
  track: { height: 6, marginTop: 10, borderRadius: 6, overflow: "hidden", backgroundColor: "#ffffff17" },
  fill: { height: 6, borderRadius: 6, backgroundColor: "#ff4777" },
  toggle: { justifyContent: "center", minHeight: 44 },
  switch: { width: 46, padding: 3, borderRadius: 24, backgroundColor: "#64646c" },
  on: { backgroundColor: colors.pink, alignItems: "flex-end" },
  thumb: { height: 22, width: 22, borderRadius: 11, backgroundColor: "#fff" },
  member: { padding: 16 },
  revoke: { minHeight: 44, padding: 10, borderRadius: 22, backgroundColor: "#ffffff0e", justifyContent: "center" },
  field: { gap: 8 },
  choices: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  option: { minHeight: 44, paddingHorizontal: 12, borderWidth: 1, borderColor: "#ffffff29", borderRadius: 22, justifyContent: "center" },
  selectedOption: { borderColor: "#ff4777", backgroundColor: "#ff04461f" },
});
