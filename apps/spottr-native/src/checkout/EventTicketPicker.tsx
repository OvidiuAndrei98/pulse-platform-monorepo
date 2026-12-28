import React from "react";
import {StyleSheet,View} from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import {getTicketAvailability,ticketQuantityLimit} from "@packages/app-core/checkout/ticketAvailability";
import {groupKey,groupLimit,groupPriceRon,individualCount} from "@packages/app-core/checkout/offers";
import {formatRon} from "@packages/app-core/events/serviceFee";
import type {Event} from "../data/events";
import {StateSurface,ValueText} from "../ui/StateMotion";
import {Text} from "../ui/Text";
import {TicketQuantityStepper} from "../ui/TicketQuantityStepper";
import {colors} from "../ui/theme";
import {usePreferences} from "../usePreferences";

type Step=(id:string,delta:number)=>void;
type Props={event:Event;quantities:Record<string,number>;onStep:Step;onGroups:Step;now:number;disabled?:boolean;paidOnly?:boolean};
export function EventTicketPicker({event,quantities,onStep,onGroups,now,disabled,paidOnly=false}:Props) {
  const {copy,language}=usePreferences(),ended=Date.parse(event.endTime)<=now, ro=language==="ro";
  // Append newly unlocked tickets below the original selection, keeping the scroll anchor.
  const tickets=event.ticketTypes.filter(ticket=>!paidOnly||ticket.priceRon>0).sort((a,b)=>
    Number(!!a.accessPolicy)-Number(!!b.accessPolicy) || a.priceRon-b.priceRon);
  const firstAvailable=tickets.find(ticket=>getTicketAvailability(ticket,now)==="available")?.id;
  return <View style={{gap:10}}>
    {!paidOnly && tickets.some(ticket=>ticket.priceRon===0) && <Text style={s.note}>{copy("checkout.freeIndividualBooking")}</Text>}
    {tickets.map(ticket=>{
      const status=getTicketAvailability(ticket,now),enabled=!ended&&status==="available",value=quantities[ticket.id]??0;
      const statusKey=status==="sold-out"?"checkout.soldOut":status==="sales-not-started"?"checkout.salesNotStarted":"checkout.salesEnded";
      const group=ticket.groupOffer, singles=individualCount(ticket,quantities), count=quantities[groupKey(ticket.id)]??0;
      const price=groupPriceRon(ticket), saving=group ? group.size*ticket.priceRon-price : 0;
      const name=(ro?"Grup de ":"Group of ")+group?.size;
      const maxGroups=groupLimit(event.ticketTypes,quantities,ticket.id,now);
      return <Animated.View key={ticket.id} entering={ticket.accessPolicy?FadeIn.duration(175):undefined}>
        <StateSurface testID={"event-ticket-"+ticket.id} background={value>0?"#ff00441a":colors.surface}
          border={value>0?colors.accent:colors.inputBorder} style={s.surface}>
          <View style={s.row}>
            <View style={{flex:1,minWidth:0,gap:5}}>
              <Text style={s.name}>{ticket.name}</Text>
              {!!ticket.description && <Text style={s.note}>{ticket.description}</Text>}
              {!!ticket.accessPolicy && <Text style={s.unlocked}>{ro?"Deblocat":"Unlocked"}</Text>}
            </View>
            {(!enabled || group?.individualSales!==false) && <Text style={[s.price,!enabled&&{color:colors.muted}]}>
              {enabled?(ticket.priceRon===0?copy("checkout.free"):formatRon(ticket.priceRon)):copy(statusKey)}
            </Text>}
          </View>
          {group?.individualSales!==false && <View style={s.row}>
            <Text style={s.note}>{group?(ro?"Individual":"Single ticket"):""}</Text>
            <TicketQuantityStepper name={ticket.name} value={enabled?singles:0}
              maximum={Math.max(0,ticketQuantityLimit(event.ticketTypes,quantities,ticket.id,now)-(value-singles))}
              disabled={disabled||!enabled} onStep={delta=>onStep(ticket.id,delta)}
              testIDPrefix={paidOnly && ticket.id===firstAvailable?"checkout":(paidOnly?"checkout-ticket-":"event-ticket-")+ticket.id}/>
          </View>}
          {group && <View style={s.group} testID={"ticket-group-"+ticket.id}>
            <View style={s.row}>
              <Text style={s.name}>{name}</Text>
              <Text style={s.price}>{formatRon(price)+(ro?" / grup":" / group")}</Text>
            </View>
            <Text style={s.note}>{formatRon(price/group.size)+(ro?" / persoană":" / person")}</Text>
            {saving>0 && group.individualSales && <Text style={s.unlocked}>
              {(ro?"Economisești ":"Save ")+formatRon(saving)+(ro?" pe grup":" per group")}
            </Text>}
            <View style={s.row}>
              <View style={{flex:1,minWidth:0}}><ValueText style={[s.note,{minHeight:36}]} accessibilityLiveRegion="polite">
                {count ? count+(ro?count===1?" pachet":" pachete":count===1?" package":" packages")+" · "+count*group.size+(ro?" bilete":" tickets") :
                  !maxGroups ? now<Date.parse(group.startsAt)?copy("checkout.salesNotStarted"):now>=Date.parse(group.endsAt)?copy("checkout.salesEnded"):
                    ro?"Indisponibil":"Unavailable" : group.size+(ro?" bilete":" tickets")}
              </ValueText></View>
              <TicketQuantityStepper name={ticket.name+" · "+name} value={count} maximum={maxGroups}
                disabled={disabled||!enabled} onStep={delta=>onGroups(ticket.id,delta)}
                testIDPrefix={(paidOnly?"checkout-group-":"event-group-")+ticket.id}/>
            </View>
          </View>}
        </StateSurface>
      </Animated.View>;
    })}
  </View>;
}
const s=StyleSheet.create({
  surface:{borderWidth:1,borderRadius:16,padding:16,gap:12},
  group:{borderTopWidth:1,borderTopColor:colors.inputBorder,paddingTop:14,gap:6},
  row:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:10},
  name:{fontSize:15,fontWeight:"600",color:colors.text,flexShrink:1},
  note:{fontSize:13,lineHeight:18,color:colors.muted,flexShrink:1},
  price:{fontSize:14,fontWeight:"600",color:colors.accent,maxWidth:"50%",textAlign:"right"},
  unlocked:{fontSize:13,lineHeight:18,color:colors.success,fontWeight:"500"},
});
