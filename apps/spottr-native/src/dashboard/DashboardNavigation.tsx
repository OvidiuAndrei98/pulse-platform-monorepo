import React, { useEffect, useMemo, useState } from "react";
import { Keyboard, Pressable, ScrollView, StyleSheet, View } from "react-native";
import {
  ArrowUpRight, Calendar, LayoutDashboard, LogOut, Megaphone,
  ChevronRight, ScanLine, Plus, QrCode, ReceiptText, ShieldCheck, Shirt, Ticket, User, WalletCards,
  type LucideIcon,
} from "lucide-react-native";
import {
  studioGroups, studioTabs, studioTabFor, ORGANIZER_SIDEBAR_WIDTH, organizerDestinations, organizerNavigation,
  type OrganizerDestination,
} from "@packages/app-core/navigation/organizerWorkspace";
import { usePreferences } from "../usePreferences";
import { studioCopy } from "@packages/app-core/dashboard/financialStudio";
import { GroupBack } from "../groups/GroupBack";
import { ActionButton } from "../ui/ActionButton";
import { useTabBarMotion } from "../navigation/MainTabBar";
import { TabBar } from "../navigation/TabBar";
import { useIsFocused } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "../auth/AuthProvider";
import { Logo } from "../ui/Logo";
import { Text } from "../ui/Text";
import { colors, tokens } from "../ui/theme";

import type { DashboardSection } from "./studioNavigation";
export type { DashboardSection } from "./studioNavigation";

type NavProps = {
  section: DashboardSection | "scanner";
  onNavigate(section: string): boolean | void;
  canGoBack?: boolean;
  creatingPromotion?: boolean;
  validator?: boolean;
  onAdmin?(): void;
  onBack(): void;
};

const icons = {
  overview: LayoutDashboard, events: Calendar, promotions: Megaphone,
  scanner: QrCode, wardrobe: Shirt, finance: WalletCards,
  invoicing: ReceiptText, profile: User, purchases: Ticket,
};

function WorkspaceMenu({ section, onNavigate, validator, onAdmin, utilitiesOnly }: NavProps & { utilitiesOnly?: boolean }) {
  const { copy } = usePreferences("copy");
  const selected = section === "edit" || section === "event" || section === "new" ? "events"
    : section === "company" ? "profile" : section;
  const item = (id: string, label: string, Icon: LucideIcon, onPress = () => onNavigate(id)) => {
    const active = selected === id;
    return <Pressable key={id} testID={`dashboard-nav-${id}`} accessibilityRole="button"
      accessibilityState={active ? { selected: true } : undefined} onPress={onPress}
      style={({ pressed }) => [styles.row, (active || pressed) && styles.selected]}>
      <Icon size={18} color={active ? colors.accent : colors.muted} />
      <Text style={[styles.label, active && { color: colors.text, fontWeight: "600" }]}>{label}</Text>
    </Pressable>;
  };
  const destination = (id: OrganizerDestination) => item(id, copy(`dashboardNav.${organizerDestinations[id].label}`), icons[id]);

  return <View style={styles.menu}>
    {utilitiesOnly ? null : validator ? <View>{destination("scanner")}{destination("profile")}</View> : <>
      <ActionButton testID="dashboard-nav-new" onPress={() => onNavigate("new")} icon={<Plus size={18} />}>
        <Text>{copy("dashboardNav.newEvent")}</Text>
      </ActionButton>
      {organizerNavigation.map(group => <View key={group.label}>
        <Text style={styles.groupTitle}>{copy(`dashboardNav.${group.label}`)}</Text>
        {group.items.map(destination)}
      </View>)}
    </>}
    <View style={styles.utilities}>
      {item("public", copy("dashboardNav.openSpottr"), ArrowUpRight)}
      {onAdmin && item("admin", copy("dashboardNav.administration"), ShieldCheck, onAdmin)}
      {item("logout", copy("dashboardNav.logout"), LogOut)}
    </View>
  </View>;
}

export function DashboardSidebar(props: NavProps) {
  const { copy } = usePreferences("copy");
  return <View testID="dashboard-sidebar" style={styles.sidebar}>
    <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }}>
      <View style={{ padding: 8, gap: 4 }}>
        <View style={{flexDirection:"row",alignItems:"center",gap:4}}><Logo size={24}/><Text style={styles.brand}>SPOTTR</Text></View>
        <Text style={styles.workspaceTitle}>{copy("dashboardNav.organizer")}</Text>
      </View>
      <WorkspaceMenu {...props} />
    </ScrollView>
  </View>;
}

const dockIcons = { events: Calendar, scanner: ScanLine, wardrobe: Shirt };
const studioRoutes = studioTabs.map(name => ({ name, key: "studio-" + name }));

export const StudioDock = React.memo(function StudioDock({ section, onNavigate }: Pick<NavProps, 'section' | 'onNavigate'>) {
  const { copy } = usePreferences("copy");
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const [typing, setTyping] = useState(Keyboard.isVisible());
  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", () => setTyping(true));
    const hide = Keyboard.addListener("keyboardDidHide", () => setTyping(false));
    return () => { show.remove(); hide.remove(); };
  }, []);
  const index = studioTabs.indexOf(studioTabFor(section));
  const { user } = useAuth("account");
  const { motion, select } = useTabBarMotion(index, user?.id ?? "", name => {
    if (!focused || typing) return false;
    return onNavigate(name) !== false;
  });
  const artwork = useMemo(() => studioTabs.map(id => {
    const Icon = id === "overview" || id === "studio" ? undefined : dockIcons[id];
    return {
      testID: "dashboard-nav-" + id,
      label: id === "studio" ? "Studio" : copy("dashboardNav." + organizerDestinations[id].label),
      icon: Icon && <Icon size={26} strokeWidth={2} color="white" />,
    };
  }), [copy]);
  const state = useMemo(() => ({ index, routes: studioRoutes }), [index]);
  if (typing) return null;
  return <View style={StyleSheet.absoluteFill} pointerEvents="box-none" testID="studio-dock">
    <TabBar state={state} insets={insets} interactionEnabled={focused} darkenBackdrop
      indicatorMotion={motion} onSelectTab={select} artwork={artwork} />
  </View>;
});

export function StudioHub(props: NavProps) {
  const { copy } = usePreferences("copy");
  const { user } = useAuth("account");
  const name = user?.username || copy("dashboardNav.organizer");
  return <>
    <Text accessibilityRole="header" style={{ color: colors.text, fontSize: 28, lineHeight:34, fontWeight: "700" }}>Studio</Text>
    <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
      <View style={styles.initials}><Text style={styles.headerTitle}>{name.slice(0, 2).toUpperCase()}</Text></View>
      <View style={{ flex: 1, gap: 4 }}><Text style={styles.headerTitle}>{name}</Text>
        <Text style={styles.label}>{copy("dashboardNav.studioAccount")}</Text></View>
    </View>
    {studioGroups.map(group => <View key={group.label} style={{ gap: 10 }}>
      <Text style={styles.headerTitle}>{copy("dashboardNav." + group.label)}</Text>
      <View style={styles.panel}>{group.items.map((id, i) => {
        const Icon = icons[id];
        const color = id === "finance" || id === "purchases" ? "#73e3bc" : id === "invoicing" ? "#ffc572" : colors.accent;
        return <Pressable accessibilityRole="button" key={id} testID={"dashboard-nav-" + id}
          onPress={() => props.onNavigate(id)} style={styles.hubRow}>
          <Icon size={20} color={color} />
          <View style={[styles.hubBody, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth }]}>
            <Text style={{ color: colors.text, fontSize: 16, fontWeight: "600" }}>{copy("dashboardNav." + organizerDestinations[id].label)}</Text>
            <Text style={styles.label}>{copy("dashboardNav." + id + "Hint")}</Text>
          </View>
          <ChevronRight size={18} color={colors.muted}/>
        </Pressable>;
      })}</View>
    </View>)}
    <WorkspaceMenu {...props} utilitiesOnly />
  </>;
}

export function DashboardHeader({ section, onBack, validator, onNavigate, creatingPromotion, canGoBack = true }: NavProps) {
  const { copy, language } = usePreferences();
  const financial = studioCopy(language);
  const subtitle = section === "finance" ? financial.finance : section === "promotions" && !creatingPromotion ? financial.subtitle : undefined;
  const label = section in organizerDestinations ? organizerDestinations[section as OrganizerDestination].label : "company";
  return <View testID="dashboard-header" style={styles.header}>
    {canGoBack && <GroupBack onPress={onBack}/>}
    <View style={{flex:1,gap:2}}>
      <Text accessibilityRole="header" style={[styles.headerTitle,{fontSize:24,lineHeight:30}]}>{creatingPromotion ? financial.create : copy("dashboardNav." + label)}</Text>
      {!!subtitle && <Text style={styles.label}>{subtitle}</Text>}
    </View>
    {validator && <ActionButton tone="secondary" accessibilityLabel={copy("dashboardNav.profile")}
      icon={<User size={18}/>} onPress={() => onNavigate("profile")} />}
  </View>;
}

const styles = StyleSheet.create({
  panel: { backgroundColor: colors.profilePanel, borderRadius: 24, borderCurve: "continuous", paddingHorizontal: 16 },
  hubRow: { flexDirection: "row", alignItems: "center", gap: 16 },
  hubBody: { flex: 1, paddingVertical: 16, minHeight: 76, justifyContent: "center", gap: 4, borderColor: colors.line },
  initials: { width: 56, height: 56, backgroundColor: colors.profilePanel, borderRadius: 28, alignItems:"center", justifyContent:"center" },
  sidebar: { width: ORGANIZER_SIDEBAR_WIDTH, backgroundColor: colors.surface, borderRightWidth: 1, borderColor: colors.line },
  header: { flexDirection: "row", alignItems: "center", gap: 12, paddingTop: 16, paddingBottom: 8, paddingHorizontal: 20, minHeight: 64 },
  headerTitle: { flexShrink: 1, color: colors.text, fontSize: 18, fontWeight: "700" },
  brand: { color: colors.text, fontSize: 21, fontWeight: "700", letterSpacing: 0.6 },
  workspaceTitle: { color: colors.muted, fontSize: 13, fontWeight: "600" },
  menu: { gap: 20 },
  groupTitle: { marginBottom: 4, paddingHorizontal: 12, color: colors.muted, fontSize: 12 },
  row: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, paddingVertical: 8, borderRadius: tokens.radius.field, borderCurve: "continuous" },
  selected: { backgroundColor: "#ffffff1a" },
  label: { flexShrink: 1, color: colors.muted, fontSize: 14, lineHeight: 20 },
  utilities: { borderTopWidth: 1, borderColor: colors.line, paddingTop: 12 },
});
