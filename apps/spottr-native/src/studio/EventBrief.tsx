import React,{useState} from "react";
import { View, StyleSheet } from "react-native";
import Svg,{ Defs,LinearGradient as Gradient,Stop,Path } from "react-native-svg";
import { LinearGradient } from "expo-linear-gradient";
import { phoneCopy } from "@packages/app-core/studio/phoneEvent";
import { studioFreePlaces } from "@packages/app-core/studio/operations";
import { ArrowRight,Calendar,ClipboardCheck,CheckCircle,ChevronRight,Circle,CloudDownload,Copy,FileText,History,Link2,Mail,MapPin,Megaphone,Pencil,ScanLine,Search,Shirt,Ticket,UsersRound,Wallet } from "lucide-react-native";
import { useQuery } from "@tanstack/react-query";
import { useSummaryFocus } from "./SummaryPane";
import { entryCurve,summaryModel,timeLabel,loadTeamPreview,teamPreview,teamPreviewKey,type Destination, type SummaryTarget } from "@packages/app-core/studio/summary";
import type { StudioOperations } from "@packages/app-core/studio/operations";
import type { Overview } from "@packages/app-core/wardrobe/model";
import { accountApi, useAuth } from "../auth/AuthProvider";
import { scannerApi } from "../scanner/runtime";
import { EventImage,Feedback,Loading } from "../ui/common";
import { Text } from "../ui/Text";
import { MotionPressable as Button } from "../ui/MotionPressable";
import { FlowButton } from "./FlowControls";
import { flowColors, useFlowLayout } from "./flowTheme";
import { PhoneAccountGroup, PhoneAccountRow, phonePanel } from "./AccountSections";
import { useStudioDesktop } from "./useStudioDesktop";
import { brief as b } from "./briefStyles";
import { liveTeam, mobileSummaryPhase } from "@packages/app-core/studio/liveSummary";
import { LiveTeamRows, MobileEventSummary } from "./MobileLiveSummary";
import { settingsStyles } from "../profile/settingsStyles";

export { brief } from "./briefStyles";

type Model=ReturnType<typeof summaryModel>;
const icons={scanner:ScanLine,tickets:Ticket,guests:Mail,offline:CloudDownload,scans:History,team:UsersRound,links:Link2,
  wardrobe:Shirt,finance:Wallet,edit:Pencil,duplicate:Copy,promotions:Megaphone,details:FileText};
const muted="#b1b1bd",pink="#ff6587",green="#65dfb9",line="#2b2b32";
function EventPanel({ phone, title, action, children, inset }: {
  phone: boolean; title: string; action?: React.ReactNode; children: React.ReactNode; inset?: boolean;
}) {
  if (phone) return <PhoneAccountGroup title={title} action={action}>
    {inset ? <View style={mobile.inset}>{children}</View> : children}
  </PhoneAccountGroup>;
  const heading = <Text style={b.h2}>{title}</Text>;
  return <View style={b.panel}>
    {action ? <View style={b.split}>{heading}{action}</View> : heading}
    {children}
  </View>;
}

const mobile = StyleSheet.create({
  inset: { padding: 16 },
  team: { paddingHorizontal: 14, marginVertical: 0, minHeight: 60 },
  action: { minHeight: 44, paddingBottom: 6, flexShrink: 1 },
});

export function Trail({model,title,event,list}:{model:Model;title:string;event:string;list?():void}){
  const {wide}=useFlowLayout();
  if(!wide)return null;
  return <View style={[b.row,{minHeight:28}]}>
    <Button accessibilityRole="button" disabled={!list} testID="flow-edition-back" onPress={list}><Text style={b.sub}>{model.copy.events}</Text></Button>
    <ChevronRight size={14} color={muted}/><Text numberOfLines={1} style={[b.sub,{flexShrink:1}]}>{event}</Text>
    <ChevronRight size={14} color={muted}/><Text style={b.text}>{title}</Text>
  </View>;
}
export function Counters({model, phone = false}:{model:Model; phone?:boolean}){
  const {width,wide}=useFlowLayout();
  const compact=width<990;
  if(!model.state.showSales)return null;
  return <View style={[phone ? phonePanel : b.panel,{padding:0,paddingVertical:compact?0:18,flexDirection:"row",flexWrap:"wrap"}]}>
    {model.metrics.map(({label,value,unit,hint,good},i)=>{
      const Icon=[ScanLine,Ticket,Wallet,Mail][i]!;
      return <View key={label} style={{width:compact?"50%":"25%",gap:compact?4:6,paddingHorizontal:width>1180?22:width<360?9:14,paddingVertical:compact?12:0,
        borderLeftWidth:i%(compact?2:4)?1:0,borderTopWidth:compact&&i>1?1:0,borderColor:line}}>
        <View style={[b.row,{gap:5}]}><Icon size={wide?16:14} color={muted}/><Text style={[b.sub,{fontSize:wide?13:12,flexShrink:1,color:"#dddde4"}]}>{label}</Text></View>
        <Text style={[b.number,{fontSize:width>1180?32:24}]}>{value} <Text style={[b.sub,{fontWeight:"400",letterSpacing:0}]}>{unit}</Text></Text>
        <Text style={[b.sub,{fontSize:wide?12:11},good&&{color:green}]}>{hint}</Text>
      </View>;
    })}
  </View>;
}
function Curve({model,data}:{model:Model;data:StudioOperations}){
  const {wide}=useFlowLayout();
  const [hour,set]=useState(true);
  const {path,fill,times,ticks,full,hasHour,values,bucketMinutes}=entryCurve(data,hour);
  const {copy}=model;
  const h=wide?164:140;
  return <View style={[b.panel,!wide&&{padding:14}]}>
    <View style={[b.split,{flexWrap:"wrap"}]}><Text style={[b.h2,!wide&&{fontSize:16}]}>{copy.chart}</Text>
      <View style={[b.row,{gap:0,padding:3,borderRadius:22,backgroundColor:"#232329"}]}>
        {(hasHour?[false,true]:[false]).map(v=><Button key={String(v)} accessibilityRole="tab" accessibilityState={{selected:full===v}} onPress={()=>set(v)}
          style={{paddingHorizontal:wide?12:9,justifyContent:"center",minHeight:34,borderRadius:20,backgroundColor:full===v?"#3a3a43":"transparent"}}>
          <Text style={[b.sub,{fontSize:12},full===v&&{color:"white"}]}>{v?copy.hour:"15 min"}</Text></Button>)}
      </View>
    </View>
    <Text style={[b.sub,{fontSize:12,marginTop:5}]}><Text style={b.link}>●  </Text>{copy.series(bucketMinutes)}</Text>
    <View style={{marginTop:20,height:h,marginLeft:26}}>
      {ticks.map((tick,i)=><View key={i} style={{position:"absolute",left:0,right:0,top:i*h/4,borderStyle:"dashed",borderColor:"#ffffff18",borderTopWidth:1}}>
        <Text style={[b.sub,{position:"absolute",left:-26,top:-10,fontSize:11}]}>{tick}</Text></View>)}
      <Svg width="100%" height={h} viewBox="0 0 520 160" preserveAspectRatio="none" accessibilityLabel={copy.series(bucketMinutes)+" "+values.join(", ")}>
        <Defs><Gradient id="area" x1="0%" y1="0%" x2="0%" y2="100%"><Stop offset="0" stopColor="#ff004f" stopOpacity=".4"/><Stop offset="1" stopColor="#ff004f" stopOpacity="0"/></Gradient></Defs>
        <Path d={fill} fill="url(#area)"/><Path d={path} fill="none" stroke="#ff275c" strokeWidth={2.5} vectorEffect="non-scaling-stroke"/>
      </Svg>
    </View>
    <View style={[b.split,{marginLeft:26,minHeight:24}]}>{times.map((label,i)=><Text key={i} style={[b.sub,{fontSize:11}]}>{label}</Text>)}</View>
  </View>;
}
export function RecentEntries({id,data,model,history,search}:{id:string;data:StudioOperations;model:Model;history():void;search?():void}){
  const {controller,user}=useAuth("account"),token=controller.getToken();
  const focused=useSummaryFocus();
  const {copy}=model;
  const recent=useQuery({queryKey:["studio-last-scans",user?.id,id,data.scans.totalScanned],
    queryFn:({signal})=>scannerApi.historyPage(id,token!,"all",undefined,signal),
    enabled:focused&&!!token&&!!data.scans.totalScanned,retry:false,staleTime:15000,gcTime:15000});
  return <View style={b.panel}>
    <View style={b.split}><Text style={b.h2}>{search?copy.history:copy.latest}</Text>
      <Button accessibilityRole="button" style={b.row} onPress={search||history}><Text style={b.link}>{search?copy.search:copy.past}</Text>
        {search?<Search size={16} color={pink}/>:<ArrowRight size={16} color={pink}/>}</Button></View>
    {recent.isError?<Feedback title={copy.error} retry={()=>void recent.refetch()}/>:recent.isLoading?<Loading/>:
      !recent.data?.scans.length?<Text style={b.sub}>{copy.empty}</Text>:recent.data.scans.slice(0,search?5:3).map((item,i)=>
        <Button key={item.ticketId} style={[b.line,i>0&&b.border]} accessibilityRole="button" onPress={history}>
          <View style={b.avatar}><Ticket color="#85ceff" size={16}/></View><View style={{flex:1}}><Text style={b.text}>{item.ticketType}</Text>
            <Text style={b.sub}>{item.scannedBy?.name||item.source}</Text></View>
          <Text style={b.sub}>{timeLabel(item.validatedAt)}</Text><ChevronRight size={14} color={muted}/></Button>)}
    {search&&<Button testID="flow-report-history" onPress={history} accessibilityRole="button"><Text style={b.link}>{copy.past}</Text></Button>}
  </View>;
}
function TeamPreview({ data, model, openLinks, openTeam, teamAction }: { openTeam?():void; teamAction?:string; data?: StudioOperations; model: Model; openLinks(): void }) {
  const { controller, user } = useAuth("account");
  const phone = !useStudioDesktop();
  const token = controller.getToken();
  const focused = useSummaryFocus();
  const { copy, state: { internal } } = model;
  const query = useQuery({
    queryKey: ["studio-team-preview", user?.role, data && user && teamPreviewKey(data, user.id, internal, phone && internal)],
    enabled: focused && !!data && !!token && !!user,
    gcTime: 0,
    retry: false,
    queryFn: ({ signal }) => {
      if (!data || !user || !token) throw new Error("TEAM_PREVIEW_UNAVAILABLE");
      const id = data.eventId;
      return loadTeamPreview(data, user.id, internal, {
        entry: () => scannerApi.staff(id, token, signal),
        desk: () => accountApi<Overview>("/wardrobe/events/" + id + "?includeAudit=false", { token, signal }),
        links: () => scannerApi.accesses(id, token),
      }, phone);
    },
  });
  const preview = query.isSuccess ? query.data : undefined;
  if (phone && (internal || model.state.prepare) && data) return <LiveTeamRows model={model} openTeam={openTeam} teamAction={teamAction} openLinks={openLinks}
    {...liveTeam(data, preview, Date.now(), model)}/>;
  const { avatars, members, links } = teamPreview(data, preview, Date.now());
  return <>
    <View style={[b.split, { marginVertical: 14 }, phone && mobile.team]}>
      <View style={[b.row, { gap: 0 }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {phone && !avatars.length && <View style={settingsStyles.settingsTile}><UsersRound size={17} color={flowColors.pink}/></View>}
        {avatars.map(({ initials, backgroundColor, color }, index) =>
          <View key={index} style={[b.avatar, { width: 35, height: 35, marginLeft: index ? -7 : 0, backgroundColor }]}>
            <Text style={{ color, fontSize: 12, fontWeight: "700" }}>{initials}</Text>
          </View>)}
      </View>
      <Text style={b.sub}>{members == null ? (query.isFetching ? "…" : "—") : copy.members(members)}</Text>
    </View>
    {internal && (
    <Button style={b.line} accessibilityRole="button" onPress={openLinks}>
      <View style={b.icon}><Link2 size={18} color={pink}/></View>
      <View style={{ flex: 1 }}><Text style={b.text}>{copy.links}</Text><Text style={b.sub}>{copy.scanOnly}</Text></View>
      <Text style={b.sub}>{links ?? (query.isFetching ? "…" : "—")}</Text><ChevronRight color={muted} size={16}/>
    </Button>)}
  </>;
}
export function EventBrief({event,pending,prepared,history,invites,discounts,failed,model,data,go,more,status,readOnly,checking,editLabel}:{event:{id:string;title:string;bannerUrl?:string|null};model:Model;data?:StudioOperations;
  go(to:SummaryTarget):void;history?():void;invites(create:boolean):void;discounts?():void;failed:boolean;
  prepared?:boolean; pending?:number; more:React.ReactNode;status:string;readOnly:boolean;checking:boolean;editLabel:string}){
  const {wide,width,narrow}=useFlowLayout();
  const columns=width>=990;
  const phone = !useStudioDesktop();
  const {state,copy}=model;
  const phase = phone ? mobileSummaryPhase(state) : undefined;
  const free = data && studioFreePlaces(data.cloakroom);
  const places = !data ? "—" : !data.cloakroom.zones ? (copy.ro ? "Configurează" : "Set up") :
    free == null ? "—" : free + " / " + data.cloakroom.capacity + (copy.ro ? " libere" : " free");
  const needsEdit = (to: SummaryTarget) => to === "edit" || to === "promotions" || to === "editDetails" || to === "editTickets";
  const enabled=(to:Destination)=>!readOnly || !needsEdit(to);
  const link=(to:Destination,label:string)=><Button style={[b.row,phone&&mobile.action]} onPress={()=>go(to)} accessibilityRole="button"><Text style={b.link}>{label}</Text><ArrowRight size={14} color={pink}/></Button>;
  const lines=(items:(Model["checks"][number] & {target?: SummaryTarget})[], review = false)=>items.filter(({to})=>enabled(to)).map(({to,label,done,note,target},i)=>{
    const Icon=done==null?icons[to]:done?CheckCircle:Circle;
    const value = note ?? (done == null ? "" : done ? copy.ready : copy.open);
    if (phone) return <PhoneAccountRow key={to} first={i === 0} testID={(review ? "event-check-" : "event-action-") + to}
      icon={Icon} title={to==="guests" && discounts ? phoneCopy(copy.ro).guests : label} value={value} success={!!done} busy={checking && needsEdit(target ?? to)} onPress={() => go(target ?? to)} />;
    return <Button key={to} style={[b.line,i>0&&b.border]} accessibilityRole="button" onPress={()=>go(to)}>
      <View style={b.icon}><Icon size={19} color={pink}/></View><Text style={[b.text,{flex:1}]}>{label}</Text>
      <Text style={[b.sub,done&&{color:green}]}>{value}</Text><ChevronRight size={15} color={muted}/></Button>;
  });
  return <>
    <View style={[{minHeight:wide?158:124,padding:wide?26:16,gap:wide?9:6,justifyContent:"center",borderRadius:20,overflow:"hidden",backgroundColor:"#171419",borderWidth:1,borderColor:line},phone&&phonePanel,phone&&{borderWidth:0},phase&&{minHeight:132}]}>
      <EventImage uri={event.bannerUrl ?? undefined} fadeIn={false} style={StyleSheet.absoluteFill}/>
      <LinearGradient style={StyleSheet.absoluteFill} colors={phase?["#0c0b10f2","#100d13cc","#0b090f55"]:["#18141afc","#151218ea","#0b090f4f"]} locations={[0,.22,.85]} start={{x:0,y:.5}} end={{x:1,y:.5}}/>
      {phase && phase !== "live" && <LinearGradient style={StyleSheet.absoluteFill} colors={["#09090b00","#09090ba6"]}/>}
      <View style={[b.row,{flexWrap:"wrap"}]}>
        <View style={[b.badge,state.live&&{backgroundColor:"#0d352e"}]}><Text style={[b.text,{fontSize:12},state.live&&{color:green}]}>●  {state.live?"Live":status}</Text></View>
        {wide&&<Text style={b.sub}>{model.subtitle}</Text>}
        <View style={[b.row,{marginLeft:"auto",marginRight:wide?-10:-8,marginTop:wide?-10:-6,marginBottom:wide?-6:-4,gap:wide?8:6}]}>
          {phone && more}
          {state.live&&!readOnly&&(
            <Button accessibilityRole="button" accessibilityLabel={editLabel} testID="studio-mEdit" disabled={checking} onPress={()=>go("edit")}
              style={[b.pill,{minHeight:44,paddingHorizontal:wide?16:12,backgroundColor:"#101014cc",borderColor:"#ffffff30",borderWidth:1}]}>
              <Pencil color="white" size={16}/>
              <Text style={[b.text,{fontSize:wide?14:13}]}>{wide?editLabel:copy.edit}</Text>
            </Button>
          )}
          {!phone && more}
        </View>
      </View>
      {phone ? <Button testID="studio-edition-details" accessibilityRole="button" accessibilityLabel={phoneCopy(copy.ro).details} onPress={()=>go("details")} style={{gap:6,minHeight:48}}>
        <Text style={[b.title,{fontSize:28}]}>{event.title} ›</Text>
        <Text style={[b.sub,{color:"white",fontSize:13}]}>{[model.venue,model.stamp].filter(Boolean).join(" · ")}</Text>
      </Button> : <>
      <Text accessibilityRole="header" style={[b.title,{fontSize:wide?36:28}]}>{event.title}</Text>
      <View style={[b.row,{flexWrap:"wrap",gap:5}]}>
        <MapPin size={14} color="white"/><Text style={[b.sub,{color:"white",fontSize:wide?13:12,flexShrink:1}]}>{model.venue}</Text>
        <Calendar size={14} color="white"/><Text style={[b.sub,{color:"white",fontSize:wide?13:12}]}>{model.stamp}</Text>
      </View></>}
    </View>
    {phone ? <View style={{flexDirection:narrow ? "column" : "row",gap:10}}>
      {model.actions.filter(({to})=>enabled(to)).map(({to,label},index) =>
        <FlowButton key={to} squircle stacked={narrow} icon={to==="scans" && state.prepare ? ClipboardCheck : icons[to]} label={label}
          id={to==="edit" ? "studio-mEdit" : "event-primary-"+to}
          subtitle={to==="wardrobe" ? places : undefined} light={to==="wardrobe" || index===1}
          disabled={checking && needsEdit(to)} onPress={()=>go(to)}/>)}
    </View> : <View style={b.split}>{wide&&<Text style={b.h2}>{model.heading}</Text>}
      <View style={[b.row,!wide&&{flex:1}]}>{model.actions.filter(({to})=>enabled(to)).map(({to,label},i)=>{
        const Icon=icons[to];
        return <Button key={to} testID={to === "edit" ? "studio-mEdit" : "event-primary-" + to}
          accessibilityRole="button" disabled={checking && needsEdit(to)} onPress={() => go(to)}
          style={[b.pill, !i && {backgroundColor:"#d6003c"}, !wide && {flex:1,paddingHorizontal:6}]}>
          <Icon color="white" size={16}/>
          <Text style={[b.text,{fontSize:wide?14:13,flexShrink:1,textAlign:"center"}]}>{label}</Text>
        </Button>;
      })}</View>
    </View>}
    {phase ? (
      data && data.eventId === event.id ? <MobileEventSummary key={event.id + phase} phase={phase} pending={pending}
        renderChecklist={items => lines(items, true)} model={model} data={data} readOnly={readOnly} checking={checking}
        go={go} prepared={prepared} history={history ?? (() => go("scans"))} invites={invites} team={(openTeam,teamAction)=><TeamPreview data={data} model={model} openTeam={openTeam} teamAction={teamAction} openLinks={() => go("links")}/>}/>
        : <View style={[phonePanel,{minHeight:223,justifyContent:"center"}]}>{failed ? <Text style={b.sub}>{copy.error}</Text> : <View accessibilityState={{busy:true}} style={{gap:20,padding:16}}>{[.55,.8,.42].map(v=><View key={v} style={{width:`${v*100}%`,height:14,borderRadius:7,backgroundColor:"#303035"}}/>)}</View>}</View>
    ) : <>
    <Counters model={model} phone={phone}/>
    <View style={columns?b.columns:b.stack}>
      <View style={[b.stack,columns&&{flex:1.8}]}>
        {state.live&&state.internal?data?<><Curve model={model} data={data}/><RecentEntries id={event.id} data={data} model={model} history={()=>go("scans")}/></>:<Loading/>:
          <EventPanel phone={phone} title={state.live?model.eventLabel:model.checklist}>{lines(state.live?model.shortcuts:model.checks)}</EventPanel>}
      </View>
      <View style={[b.stack,columns&&{flex:1,minWidth:285}]}>
        {state.live?<><EventPanel phone={phone} title={copy.wardrobe} action={link("wardrobe",copy.open)} inset>
          <View style={[b.split,{marginBottom:16,marginTop:phone?0:16}]}><Text style={b.number}>{model.free} <Text style={b.sub}>{copy.free}</Text></Text><Text style={b.sub}>{model.occupied} {copy.occupied}</Text></View>
          <View style={b.track}><View style={{backgroundColor:green,width:(100*model.occupancy+"%") as `${number}%`,height:5}}/></View>
        </EventPanel>
        <EventPanel phone={phone} title={copy.team} action={link("team",copy.viewTeam)}>
          <TeamPreview data={data} model={model} openLinks={()=>go("links")}/>
        </EventPanel>
        {state.internal&&<EventPanel phone={phone} title={copy.quick}>{lines([...(readOnly?[]:[{to:"guests" as const,label:copy.invite}]),{to:"tickets",label:copy.order}])}</EventPanel>}</>:
          <EventPanel phone={phone} title={model.eventLabel}>{lines(model.shortcuts)}
            {phone && state.internal && discounts && <PhoneAccountRow testID="event-action-codes" icon={Ticket}
              title={phoneCopy(copy.ro).codes} onPress={discounts}/>}
          </EventPanel>}
      </View>
    </View>
    </>}
  </>;
}
