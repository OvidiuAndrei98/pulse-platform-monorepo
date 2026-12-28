import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AppState, Platform, View } from "react-native";
import { useIsFocused, useNavigation } from "@react-navigation/native";
import { randomUUID } from "expo-crypto";
import { usePreferences } from "../usePreferences";
import { useEventClock } from "../data/useEventClock";
import { Feedback, IconButton, Loading } from "../ui/common";
import { ActionIcon } from "../ui/ActionIcon";
import { usePageInsets } from "../ui/usePageInsets";
import { colors } from "../ui/theme";
import { GateCamera } from "../studio/FlowScanner";
import { forgetAttempts, useAdmissions } from "./useAdmissions";
import { watchScannerConnection } from "./connection";
import { type QuickSession, isConnectivityError } from "./data";
import { scannerApi } from "./runtime";

function browserToken() {
  if (Platform.OS!=="web" || typeof location==="undefined") return;
  return new URLSearchParams(location.hash.slice(1)).get("token") || undefined;
}

type Grant = {session:QuickSession; scope:string};

// Neither the grant nor the exchanged credential enters the account store,
// a query key or the browser's persisted session.
export function QuickScannerScreen({ route }: { route?: { params?: { token?: string } } }) {
  const {copy} = usePreferences(), page = usePageInsets(), navigation = useNavigation<any>();
  // React Navigation's web adapter forwards pathname + search, omitting
  // fragments. Read the one-time fragment locally before rendering the gate.
  const [fragment,setFragment]=useState(browserToken);
  const supplied = route?.params?.token || fragment;
  useLayoutEffect(()=>{
    if(Platform.OS!=="web")return;
    const update=()=>setFragment(browserToken());
    window.addEventListener("hashchange",update);
    return ()=>window.removeEventListener("hashchange",update);
  },[]);
  const [grant, setGrant] = useState<Grant>();
  const [waiting, wait] = useState(false);
  const [failed, fail] = useState(false);
  const [retry, again] = useState(0);
  const link = useRef<string | undefined>(undefined);
  const generation = useRef(0);

  useLayoutEffect(() => {
    if (!supplied) return;
    generation.current++;
    link.current = supplied;
    if (Platform.OS === "web") {
      const url = new URL(location.href);
      url.searchParams.delete("token");
      history.replaceState(history.state,"",url.pathname+url.search);
    }
    if (fragment) setFragment(undefined);
    if (route?.params?.token) navigation.setParams({token:undefined});
    setGrant(undefined);
    fail(false);
    again(n=>n+1);
  },[supplied,navigation,fragment,route?.params?.token]);
  useEffect(() => {
    if (!retry || !link.current) return;
    const version = ++generation.current;
    wait(true);
    void scannerApi.quickSession(link.current).then(session => {
      if (version !== generation.current) return;
      link.current = undefined;
      if (Date.parse(session.expiresAt)>Date.now()) setGrant({session,scope:randomUUID()});
    }).catch(error => {
      if (version !== generation.current) return;
      if (!isConnectivityError(error)) link.current=undefined;
      fail(true);
    }).finally(() => { if (version===generation.current) wait(false); });
    return () => { generation.current++; };
  },[retry]);
  const now=useEventClock(undefined,grant && Date.parse(grant.session.expiresAt));
  useEffect(() => {
    if (grant && now>=Date.parse(grant.session.expiresAt)) setGrant(undefined);
    return () => { if (grant && Date.parse(grant.session.expiresAt)<=Date.now()) forgetAttempts(grant.scope); };
  },[now,grant]);
  const close=() => {
    generation.current++;
    if (grant) forgetAttempts(grant.scope);
    setGrant(undefined);
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.replace("Tabs");
  };
  if (!supplied && grant && now<Date.parse(grant.session.expiresAt)) {
    return <TemporaryGate key={grant.scope} grant={grant} denied={()=>setGrant(undefined)} exit={close}/>;
  }
  return <View style={{flex:1,paddingTop:page.top,paddingHorizontal:page.gutter,backgroundColor:colors.bg}}>
    <IconButton label={copy("common.back")} onPress={close}>
      <ActionIcon name="back" color="white" size={22}/>
    </IconButton>
    {waiting || supplied ? <Loading/> : <Feedback title={copy("scanner.sessionUnavailable")}
      detail={copy(failed?"scanner.invalidLink":"scanner.openActiveLink")}
      retry={link.current ? ()=>again(n=>n+1):undefined}/>}
  </View>;
}

function TemporaryGate({grant,denied,exit}:{grant:Grant; denied():void; exit():void}) {
  const {session,scope}=grant, {language}=usePreferences();
  const focused=useIsFocused();
  const [foreground,setForeground]=useState(AppState.currentState==="active");
  const [online,setOnline]=useState(true);
  const present=foreground && focused;
  useEffect(() => {
    const sub=AppState.addEventListener("change",state=>setForeground(state==="active"));
    return ()=>sub.remove();
  },[]);
  useEffect(() => {
    if (present) return watchScannerConnection(value=>setOnline(value!==false));
  },[present]);
  useEffect(()=>()=>forgetAttempts(scope),[scope]);
  const gate = useAdmissions({
    scope, online, enabled:present && online, ro:language==="ro", denied,
    current:()=>Date.now()<Date.parse(session.expiresAt),
    async validate({value,id,source},reconcile,sending) {
      if (!reconcile && ((session.accessStartsAt && Date.now()<Date.parse(session.accessStartsAt)) ||
        (session.accessEndsAt && Date.now()>=Date.parse(session.accessEndsAt)))) {
        return { status:"invalid", reason:"session_closed" };
      }
      sending();
      return scannerApi.quickValidate(session,value,Date.now(),id,source);
    },
  });
  return <GateCamera gate={gate} title={session.eventTitle} label={session.label} expiresAt={session.expiresAt}
    accessStartsAt={session.accessStartsAt} accessEndsAt={session.accessEndsAt} present={present} authorized online={online} exit={exit}/>;
}
