import React, { useCallback, useState } from "react";
import { Keyboard, Pressable, StyleSheet, View } from "react-native";
import { countLabel, entryRow, phoneCopy } from "@packages/app-core/studio/phoneEvent";
import { AppModal } from "../ui/AppModal";
import { phonePanel, PhoneAccountRow } from "./AccountSections";
import { RefreshCw } from "lucide-react-native";
import { StationCover } from "./StationCover";
import { History, ScanLine, Ticket } from "lucide-react-native";
import {
  initialRegistrySelections,
  applyRegistryFilters,
  registryGroups,
  registryOptions,
  registryStatuses,
  type RegistryStatus,
  type RegistryType,
} from "@packages/app-core/studio/registry";
import { TicketRegistry } from "../scanner/TicketRegistry";
import type { RegistryPage } from "../scanner/data";
import { Text } from "../ui/Text";
import { FlowBack, FlowButton, RoundControl, useFlowText } from "./FlowControls";
import { StudioFilters, StudioFilterTabs, StudioFilterChips } from "./StudioFilters";
import { Meter } from "./FlowHome";
import { studioTitleRow, flowColors as c, useFlowLayout } from "./flowTheme";

type Totals = Pick<RegistryPage, "totalScanned" | "totalTickets">;
type Props = {
  initial?:string; inline?:boolean; panelOnly?: boolean;
  userId: string;
  token: string;
  active: boolean;
  eventId: string;
  title?: string;
  startTime?: string;
  locationName?: string;
  bannerUrl?: string;
  exit(): void;
  scan?(): void;
  history(): void;
  onTotals(value: Totals | null): void;
};
export function FlowRoster({
  userId,
  token,
  active,
  eventId,
  title,
  startTime,
  locationName,
  bannerUrl,
  exit,
  scan,
  history,
  onTotals, inline = false, initial, panelOnly = false,
}: Props) {
  const { t, language } = useFlowText();
  const layout = useFlowLayout();
  const {top,inset,height} = layout;
  const wide = !panelOnly && layout.wide, pad = panelOnly ? 0 : layout.pad;
  const phoneRows = inline || (!wide && active);
  const [query, search] = useState("");
  const [status, tab] = useState<RegistryStatus>(initial==="checked"?"checked_in":"all");
  const [applied, apply] = useState(initialRegistrySelections);
  React.useLayoutEffect(()=>{
    if (initial==="checked") {
      tab("checked_in");
      search("");
      apply(initialRegistrySelections);
    }
  },[initial]);
  const [revision,refresh]=useState(0);
  const [empty,noResults]=useState(false);
  const [picked,select]=useState<RegistryPage["tickets"][number]>();
  const words=phoneCopy(language==="ro");
  const [gates, setGates] = useState<RegistryType[]>();
  const [types, setTypes] = useState<RegistryType[]>([]);
  const [totals, show] = useState<Totals>();
  const { values, filters } = applied[status];
  const report = useCallback((page: RegistryPage | undefined) => {
    noResults(page?.tickets.length===0);
    if (!page && phoneRows) select(undefined);
    setGates(page?.gates);
    if (phoneRows && page) apply(current=>{
      const checked=current.checked_in.values;
      if (!checked.gateId && !checked.scope && !checked.minutes) return current;
      if (!page.gates) {
        const { gateId,scope,minutes,...rest }=checked;
        return applyRegistryFilters(current,"checked_in",rest,undefined);
      }
      if (checked.gateId && !(checked.gateId==="unassigned" ? page.gates.length : page.gates.some(g=>g.id===checked.gateId))) {
        const {gateId,...rest}=checked;
        return applyRegistryFilters(current,"checked_in",rest,page.gates);
      }
      return current;
    });
    if (!page) {
      show(undefined);
      setTypes([]);
      return;
    }
    show({ totalScanned: page.totalScanned, totalTickets: page.totalTickets });
    setTypes((old) => {
      const merged = new Map(old.map((item) => [item.id, item]));
      for (const entry of registryOptions(page)) merged.set(entry.id, entry);
      return [...merged.values()];
    });
  }, [phoneRows]);
  const selection = {
    groups: registryGroups(types, t, status, language, gates),
    values,
    onApply: (value: typeof values) => {
      apply(applyRegistryFilters(applied, status, value, gates));
    },
  };
  const progress =
    inline ? (
      <View testID="flow-registry-total" style={{gap:10}} accessibilityState={{busy:!totals}}>
        <View style={[s.row,{minHeight:54}]}>
          <View style={{flex:1,minWidth:0}}>
            <Text style={[s.text,{fontSize:24,lineHeight:29,fontWeight:"700",fontVariant:["tabular-nums"]}]}>
              {totals ? totals.totalScanned+" / "+totals.totalTickets : "— / —"}
            </Text>
            <Text style={{fontSize:12,lineHeight:17,color:c.muted}}>
              {t("admitted")}{totals?.totalTickets ? " · "+Math.round(totals.totalScanned*100/totals.totalTickets)+"%" : ""}
            </Text>
          </View>
          {scan && <View style={{flex:1,flexDirection:"row"}}>
            <FlowButton squircle onPress={scan} icon={ScanLine} label={t("scan")} id="flow-registry-scan"/>
          </View>}
        </View>
        <View style={{height:6,borderRadius:3,overflow:"hidden",backgroundColor:totals?.totalTickets===0?"transparent":"#313138"}}>
          {!!totals?.totalTickets && <View style={{height:6,backgroundColor:c.pink,width:Math.min(100,totals.totalScanned*100/totals.totalTickets)+"%" as `${number}%`}}/>}
        </View>
      </View>
    ) : totals && active ? (
      <View testID="flow-registry-total" style={{ gap: 12 }}>
        <View style={[s.row, { alignItems: "baseline" }]}>
          <Text style={s.big}>{totals.totalScanned}</Text>
          <Text style={{ flex: 1, color: c.muted }}>
            / {totals.totalTickets} {t("admitted").toLocaleLowerCase()}
          </Text>
          {inline && scan ? <FlowButton squircle onPress={scan} icon={ScanLine} label={t("scan")} id="flow-registry-scan"/> :
          <Text style={{ color: c.pink, fontWeight: "700" }}>
            {totals.totalTickets ? Math.round((totals.totalScanned * 100) / totals.totalTickets) + "%" : "—"}
          </Text>}
        </View>
        <Meter value={totals.totalScanned} max={totals.totalTickets} />
      </View>
    ) : null;
  const header = (
    <View style={studioTitleRow}>
      {!wide && <FlowBack onPress={exit} />}
      <View style={{ gap: 4, flex: 1 }}>
        <Text accessibilityRole="header" style={s.title}>
          {t("regTickets")}
        </Text>
        <Text numberOfLines={1} style={{ color: c.muted }}>
          {title}
        </Text>
      </View>
      <RoundControl label={t("regLog")} icon={History} onPress={history} id="flow-registry-history" />
    </View>
  );
  const action = scan && (
    <View style={{ flexDirection: "row" }}>
      <FlowButton squircle onPress={scan} icon={ScanLine} label={t("scan")} id="flow-registry-scan" />
    </View>
  );
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: c.bg,
        paddingHorizontal: pad,
        paddingTop: inline?0:top,
        paddingBottom: inset,
        flexDirection: "row",
        gap: wide ? 26 : 0,
      }}
      testID="flow-roster"
    >
      {wide && (
        <View style={{ flex: 1, gap: 18 }}>
          <View style={{ flex: 1 }}>
            <StationCover
              event={{ id: eventId, title: title ?? t("regTickets"), startTime, locationName, bannerUrl }}
            />
            <View style={{ position: "absolute", left: 16, top: 16 }}>
              <FlowBack onPress={exit} />
            </View>
          </View>
          <View style={[s.link, { backgroundColor: "#421627" }]}>
            <Ticket size={22} color={c.pink} />
            <Text style={s.text}>{t("regTickets")}</Text>
          </View>
          <Pressable accessibilityRole="button" onPress={history} style={s.link}>
            <History size={22} color={c.pink} />
            <Text style={s.text}>{t("regLog")}</Text>
          </Pressable>
        </View>
      )}
      <View style={[{ flex: 1, gap: height < 540 ? 6 : 14 }, wide && s.panel]}>
        {!inline && header}
        {height >= 540 && progress}
        {inline && height<540 && action}
        <StudioFilters
          {...selection} autoFocus={initial==="find"}
          title={inline?words.entries:t(status === "checked_in" ? "regIn" : "regTickets")}
          count={() => null}
          placeholder={t("regSearch")}
          query={query}
          onQueryChange={search}
        />
        <StudioFilterTabs
          options={registryStatuses.map(([value, key]) => ({ value, label: inline ? countLabel(value==="all"?(language==="ro"?"Toate":"All"):value==="unused"?(language==="ro"?"Nefolosite":"Unused"):t(key),value,totals) : t(key) }))}
          value={status}
          onChange={(value) => {
            if(!inline) Keyboard.dismiss();
            tab(value);
          }}
        />
        {Object.keys(values).length > 0 && <StudioFilterChips {...selection} />}
        {inline && <View style={s.row}>
          <Pressable onPress={history} accessibilityRole="button" testID="flow-registry-history" style={[s.row,{flex:1,minHeight:44}]}>
            <History size={16} color={c.muted}/><Text style={{color:c.muted}}>{t("regLog")}</Text></Pressable>
          <RoundControl label={words.refresh} icon={RefreshCw} onPress={()=>{apply(applyRegistryFilters(applied,status,values,gates));refresh(n=>n+1);}} id="flow-registry-refresh"/>
        </View>}
        {inline && empty && !!totals?.totalTickets && !!query.trim() && status!=="all" && <Pressable testID="studio-search-all" accessibilityRole="button" onPress={()=>tab("all")}><Text style={s.text}>{words.searchAll}</Text></Pressable>}
        <View style={{flex:1}}>
        <TicketRegistry
          renderRow={phoneRows?row=>{
            const item=entryRow(row,language==="ro");
            return <PhoneAccountRow icon={Ticket} testID={"entry-"+row.ticketId} hideChevron title={item.name} detail={item.detail} value={item.time}
              image={<View style={{width:40,height:40,borderRadius:20,backgroundColor:item.colors.backgroundColor,justifyContent:"center",alignItems:"center"}}>
                {item.initials?<Text style={{color:item.colors.color,fontWeight:"600"}}>{item.initials}</Text>:<Ticket size={18} color={item.colors.color}/>}</View>}
              success={!!row.validatedAt} onPress={()=>select(row)}/>;
          }:undefined}
          key={JSON.stringify([userId,eventId,filters])}
          revision={revision}
          panel={phoneRows ? phonePanel : undefined}
          userId={userId}
          token={token}
          eventId={eventId}
          query={query}
          onResult={report}
          filters={filters}
          onTotals={onTotals}
          active={active}
        />
        </View>
        {phoneRows && picked && <AppModal open presentation="sheet" title={words.entry} onClose={()=>select(undefined)}>
          <View style={[phonePanel,{padding:16,gap:12}]}>
          <Text style={s.title}>{entryRow(picked,language==="ro").name}</Text>
          <Text style={s.text}>{entryRow(picked,language==="ro").detail}</Text>
          <Text style={s.text}>{entryRow(picked,language==="ro").date || entryRow(picked,language==="ro").time}</Text>
          <Text selectable style={s.text}>{picked.ticketId}</Text>
          </View>
        </AppModal>}
        {!inline && height >= 490 && action}
      </View>
    </View>
  );
}
const s = StyleSheet.create({
  panel: { backgroundColor: "#101013", borderRadius: 24, borderCurve: "continuous", padding: 24 },
  row: { flexDirection: "row", alignItems: "center", gap: 11 },
  title: { fontSize: 24, letterSpacing: -0.75, fontWeight: "700", color: c.ink },
  big: { fontSize: 38, fontWeight: "700", color: c.ink },
  text: { fontSize: 16, color: c.ink },
  link: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 64,
    paddingHorizontal: 16,
    borderRadius: 18,
    backgroundColor: c.panel,
  },
});
