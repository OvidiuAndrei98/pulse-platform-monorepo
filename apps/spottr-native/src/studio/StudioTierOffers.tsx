import React from "react";
import { Switch, View } from "react-native";
import { offerControls, offerPreview, type OfferTier, type TicketOptions } from "@packages/app-core/events/ticketOffers";
import { DateTimeField } from "../dashboard/DateTimeField";
import { Text } from "../ui/Text";
import { FormInput } from "../ui/FormInput";
import { e, EditorField, EditorTarget, useEditorText } from "./StudioEditorControls";
import { StudioFilterTabs } from "./StudioFilters";

export function TierOffers({ticket, update, issue}:{
  ticket:OfferTier; update(value:TicketOptions):void; issue(key:string):string|undefined;
}) {
  const {t,language}=useEditorText();
  const {groupOffer:g,accessPolicy:p}=ticket;
  const {toggleGroup,togglePolicy,group,policy,fixedPrice}=offerControls(ticket,update);
  const number=(id:string,value:number,set:(n:number)=>void)=>
    <View style={{flex:1,minWidth:124}}>
      <EditorField id={"tier-"+id} label={t(id)} numeric maxLength={10} value={value?String(value):""}
        onChange={raw=>set(/^\d+$/.test(raw)?Number(raw):0)}/>
    </View>;
  const period=(options:NonNullable<typeof p>,change:typeof policy)=>
    (["startsAt","endsAt"] as const).map(field=><DateTimeField key={field}
      value={options[field] || (field==="startsAt"?ticket.startSales:ticket.endSales)}
      label={t(field==="startsAt"?"starts":"ends")} onChange={value=>change({[field]:value})}/>);
  const tabs=(first:string,second:string,active:boolean,choose:(enabled:boolean)=>void)=>
    <StudioFilterTabs variant="editor" value={active?"on":"off"}
      options={[{value:"off",label:t(first)},{value:"on",label:t(second)}]} onChange={next=>choose(next==="on")}/>;
  const toggle=(id:string,value:boolean,change:(enabled:boolean)=>void)=>
    <View style={[e.line,{gap:12}]}>
      <Text style={[e.strong,{flex:1}]}>{t(id)}</Text>
      <Switch testID={"flow-"+id} accessibilityLabel={t(id)} value={value} onValueChange={change}/>
    </View>;
  const row=[e.line,{alignItems:"flex-start",flexWrap:"wrap",gap:14} as const];

  return <>
    {(!!g || ticket.priceRon>0) && <EditorTarget field="groupOffer" style={{gap:14}}>
      {toggle("groupOffer",!!g,toggleGroup)}
      {g && <>
        {tabs("percent","fixedPrice",g.totalPriceRon!=null,fixedPrice)}
        <View style={row}>
          {number("groupSize",g.size,size=>group({size}))}
          {g.totalPriceRon!=null ? number("groupTotal",g.totalPriceRon,totalPriceRon=>group({totalPriceRon}))
            : number("percent",g.discountPercent ?? 0,discountPercent=>group({discountPercent}))}
        </View>
        <Text accessibilityLiveRegion="polite" style={e.strong}>{offerPreview(ticket,language)}</Text>
        <View style={row}>
          {number("groupLimit",g.limit,limit=>group({limit}))}
          {number("groupsOrder",g.perOrder,perOrder=>group({perOrder}))}
        </View>
        {period(g,group)}
        {toggle("separate",g.individualSales,individualSales=>group({individualSales}))}
        <Text style={e.label}>{t("groupNoPromo")}</Text>
        {!!issue("groupOffer") && <Text style={e.error}>{issue("groupOffer")}</Text>}
      </>}
    </EditorTarget>}
    <EditorTarget field="accessPolicy" style={{gap:14}}>
      <Text style={e.section}>{t("visibility")}</Text>
      {tabs("publicSale","protectedSale",!!p,togglePolicy)}
      {p && <>
        <EditorTarget field="accessCode" style={{gap:7}}>
          <Text style={e.label}>{t("code")}</Text>
          <FormInput testID="flow-input-tier-code" style={[e.control,e.text]} variant="bare" secureTextEntry
            value={ticket.accessCode ?? ""} accessibilityLabel={t("code")} maxLength={96} autoComplete="off"
            autoCapitalize="none" autoCorrect={false} onChangeText={accessCode=>update({accessCode})}/>
          {!!issue("accessCode") && <Text style={e.error}>{issue("accessCode")}</Text>}
          <Text style={e.label}>{t("codeHint")}</Text>
        </EditorTarget>
        <View style={row}>
          {number("codeLimit",p.limit,limit=>policy({limit}))}
          {number("codeOrder",p.perOrder,perOrder=>policy({perOrder}))}
        </View>
        <Text style={e.label}>{t("codeUnits")}</Text>
        {period(p,policy)}
        {!!issue("accessPolicy") && <Text style={e.error}>{issue("accessPolicy")}</Text>}
      </>}
    </EditorTarget>
  </>;
}
