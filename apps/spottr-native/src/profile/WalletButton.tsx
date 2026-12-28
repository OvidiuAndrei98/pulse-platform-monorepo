import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Platform, Pressable, View, useWindowDimensions, type ViewProps } from "react-native";
import { requireNativeView, requireOptionalNativeModule } from "expo";
import { Image } from "expo-image";
import * as WebBrowser from "expo-web-browser";
import { API_URL } from "../config";
import { accountApi, useAuth } from "../auth/AuthProvider";
import { usePreferences } from "../usePreferences";
import type { UserTicket } from "../data/tickets";
import { Text } from "../ui/Text";
import { colors } from "../ui/theme";
import { walletLink, walletProvider } from "./walletLink";

// Expo Go and older builds have no local view manager. The ordinary ticket,
// checkout and account menu never require PassKit or wallet entitlements.
const AppleButton = Platform.OS==="ios" && requireOptionalNativeModule<{available:boolean}>("SpottrWallet")?.available
  ? requireNativeView<ViewProps & {onAdd():void}>("SpottrWallet") : null;

function GoogleButton({onAdd}:{onAdd():void}) {
  const { language }=usePreferences("copy"), ro=language==="ro";
  const {width}=useWindowDimensions();
  const compact=width < (ro ? 405 : 347);
  const source=compact
    ? ro ? require("../../assets/wallet/ro_add_to_google_wallet_add-wallet-badge.svg")
      : require("../../assets/wallet/enGB_add_to_google_wallet_add-wallet-badge.svg")
    : ro ? require("../../assets/wallet/ro_add_to_google_wallet_wallet-button.svg")
      : require("../../assets/wallet/enGB_add_to_google_wallet_wallet-button.svg");
  return <Pressable onPress={onAdd} testID="ticket-wallet-google" accessibilityRole="button"
    accessibilityLabel={ro?"Adaugă în Google Wallet":"Add to Google Wallet"}>
    <Image source={source} contentFit="contain" style={{width:compact?(ro?213:199):(ro?341:283),height:compact?55:50}}/>
  </Pressable>;
}

export function WalletButton({ticket}:{ticket:UserTicket}) {
  const {controller}=useAuth("account"), {language}=usePreferences("copy");
  const provider=walletProvider(Platform.OS,ticket.walletProviders,!!AppleButton);
  const [busy,setBusy]=useState(false), [failed,setFailed]=useState(false);
  const active=useRef<AbortController|null>(null);
  useEffect(()=>()=>{active.current?.abort();active.current=null;},[]);
  const add=async()=>{
    const token=controller.getToken();
    if (!provider || !token || active.current) return;
    const request=new AbortController();
    active.current=request;
    const current=()=>active.current===request && controller.getToken()===token;
    setBusy(true);setFailed(false);
    try {
      const response=await accountApi("/tickets/"+encodeURIComponent(ticket.id)+"/wallet?provider="+provider,
        {token,signal:request.signal});
      if (!current()) return;
      const link=walletLink(response,provider,API_URL);
      if (!link) throw new Error("INVALID_WALLET_LINK");
      if (Platform.OS==="web") window.location.assign(link);
      else await WebBrowser.openBrowserAsync(link);
    } catch { if(current())setFailed(true); }
    finally { if(current()){active.current=null;setBusy(false);} }
  };
  if (!provider) return null;
  return <View style={{padding:8,alignSelf:"center",alignItems:"center",gap:8}}>
    {busy ? <ActivityIndicator style={{height:50}} color={colors.text}/> :
      provider==="google" ? <GoogleButton onAdd={add}/> :
      AppleButton && <AppleButton testID="ticket-wallet-apple" onAdd={add} style={{width:220,height:48}}/>}
    {failed && <Text accessibilityRole="alert" style={{color:colors.warning,textAlign:"center",fontSize:13}}>
      {language==="ro"?"Nu am putut deschide Wallet. Poți folosi QR-ul din Spottr.":"Couldn’t open Wallet. You can use your Spottr QR code."}
    </Text>}
  </View>;
}
