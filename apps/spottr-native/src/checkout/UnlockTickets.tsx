import React, { useEffect, useRef, useState } from "react";
import { Keyboard, Pressable, View } from "react-native";
import { ChevronDown, ChevronUp, KeyRound } from "lucide-react-native";
import { accountApi, useAuth } from "../auth/AuthProvider";
import type { Event } from "../data/events";
import { Text } from "../ui/Text";
import { colors } from "../ui/theme";
import { FormInput } from "../ui/FormInput";
import { ActionButton } from "../ui/ActionButton";
import { usePreferences } from "../usePreferences";
import { parseUnlock, type Grant } from "./privateTickets";

export function UnlockTickets({event,sheet,onUnlock}:{event:Event;sheet:boolean;onUnlock(grant:Grant):void}) {
  const {controller}=useAuth("account"), {language}=usePreferences("copy"), ro=language==="ro";
  const [open,setOpen]=useState(false),[code,setCode]=useState(""),[busy,setBusy]=useState(false);
  const [status,setStatus]=useState<"unlocked"|"failed">();
  const running=useRef<AbortController|null>(null);
  useEffect(()=>()=>{running.current?.abort();running.current=null;},[]);
  const submit=async()=>{
    if (!code.trim() || running.current) return;
    const owner=controller.getToken(), request=new AbortController();
    running.current=request;
    const current=()=>running.current===request && controller.getToken()===owner;
    setBusy(true);setStatus(undefined);
    try {
      const response=await accountApi("/events/"+event.id+"/tickets/unlock",{
        method:"POST",body:{code:code.trim()},signal:request.signal,token:owner,
      });
      if (!current()) return;
      const grant=parseUnlock(event,response,owner);
      if (!grant) { setStatus("failed");return; }
      Keyboard.dismiss();
      onUnlock(grant);setCode("");setStatus("unlocked");setOpen(false);
    } catch { if(current())setStatus("failed"); }
    finally { if(current()){running.current=null;setBusy(false);} }
  };
  const Toggle=open?ChevronUp:ChevronDown;
  const label=ro?"Ai un cod de acces?":"Have an access code?";
  return <View style={{gap:8}}>
    <Pressable testID="event-unlock-toggle" accessibilityRole="button" disabled={busy}
      accessibilityState={{expanded:open}} style={{flexDirection:"row",alignItems:"center",gap:8,minHeight:44}}
      onPress={()=>{setStatus(undefined);setCode("");setOpen(!open);}}>
      <KeyRound size={16} color={colors.muted}/>
      <Text style={{color:colors.text,fontSize:14,fontWeight:"500"}}>{label}</Text>
      <Toggle size={16} color={colors.muted}/>
    </Pressable>
    {open && <View style={{flexDirection:"row",gap:8,alignItems:"center",flexWrap:"wrap"}}>
      <FormInput testID="event-unlock-code" accessibilityLabel={ro?"Cod de acces":"Access code"} autoFocus inSheet={sheet}
        secureTextEntry autoComplete="off" autoCorrect={false} autoCapitalize="none" maxLength={100} value={code}
        editable={!busy} returnKeyType="done" style={{flex:1,minWidth:126}} onSubmitEditing={submit}
        onChangeText={value=>{setCode(value);setStatus(undefined);}}/>
      <ActionButton testID="event-unlock" disabled={!code.trim() || busy} busy={busy} tone="primary"
        style={{paddingHorizontal:18}} title={ro?"Deblochează":"Unlock"} onPress={submit}/>
    </View>}
    {status && <Text accessibilityLiveRegion="polite" style={{color:status==="failed"?colors.warning:colors.success,fontSize:14}}>
      {status==="failed"?ro?"Nu am putut debloca oferta. Verifică acest cod.":"Couldn’t unlock the offer. Check your code.":
        ro?"Oferta a fost adăugată în listă.":"Offer added to the ticket list."}
    </Text>}
  </View>;
}
