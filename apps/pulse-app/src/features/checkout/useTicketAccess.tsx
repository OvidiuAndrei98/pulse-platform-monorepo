"use client";

import {useEffect, useLayoutEffect, useRef, useState} from "react";
import {useTranslation} from "react-i18next";
import {ChevronDown, LockKeyhole, Loader2} from "lucide-react";
import {ApiClient, ApiError, type ReadableSchema} from "@packages/api-client/client";
import {useDataProvider} from "@/core/DataProviderContext";
import type {Event} from "@/core/DataProvider";
import {ActionButton} from "@/components/ui/ActionButton";

type Grant = ReadableSchema<"TicketUnlockResponse">;
type Scope = {eventId?:string; actor?:string; session?:string|null; grants:Grant[]};
const fresh = (grant: Grant) => Date.parse(grant.expiresAt) > Date.now();

// Grants are private to the open event. Only the original public event may be
// sent back to cached lists, navigation state or sharing code.
export function useTicketAccess(event?: Event | null) {
  const {user,getToken}=useDataProvider();
  const eventId=event?.hasLockedTickets ? event.id : undefined;
  const actor=user?.properties.id, session=getToken();
  const [scope,setScope]=useState<Scope>({grants:[]});
  const [expired,setExpired]=useState(false);
  const identity=useRef(0);

  useLayoutEffect(()=>{
    identity.current++;
    setScope({eventId,actor,session,grants:[]});
    setExpired(false);
    return ()=>{identity.current++;};
  },[eventId,actor,session]);
  const current=()=>eventId && scope.eventId===eventId && scope.actor===actor &&
    scope.session===session && session===getToken();
  const grants=()=>current()?scope.grants.filter(fresh):[];
  useEffect(()=>{
    if (!scope.grants.length) return;
    const next=Math.min(...scope.grants.map(grant=>Date.parse(grant.expiresAt)));
    const expire=()=>{
      if(Date.now()<next) return;
      setScope(prev=>({...prev,grants:prev.grants.filter(fresh)}));
      setExpired(true);
    };
    const timer=window.setTimeout(expire,Math.max(0,next-Date.now()+10));
    document.addEventListener("visibilitychange",expire);
    return ()=>{window.clearTimeout(timer);document.removeEventListener("visibilitychange",expire);};
  },[scope]);

  const withOffers=(base:Event)=>{
    if(!base.hasLockedTickets || eventId!==base.id) return base;
    const tickets=base.ticketTypes??[];
    const extra=grants().filter(g=>!tickets.some(t=>t.id===g.ticket.id));
    return extra.length ? {...base,ticketTypes:[...tickets,...extra.map(g=>g.ticket)]} : base;
  };
  const tokenFor=(id:string)=>grants().find(g=>g.ticket.id===id)?.unlockToken;
  const unlock=async(code:string,signal:AbortSignal)=>{
    if(!eventId || !current()) throw new Error();
    const at=identity.current;
    const grant=await ApiClient.instance.post("/events/{id}/tickets/unlock",{
      params:{path:{id:eventId}},body:{code},signal,
    });
    if(signal.aborted || at!==identity.current || !current() || !fresh(grant)) throw new Error();
    setScope(prev=>({...prev,grants:[...prev.grants.filter(g=>g.ticket.id!==grant.ticket.id),grant]}));
    setExpired(false);
    return grant.ticket.name;
  };
  return {withOffers,tokenFor,field:(disabled:boolean)=>eventId ?
    <AccessCodeField key={eventId+"-"+actor} expired={expired} disabled={disabled} unlock={unlock}/> : null};
}

function AccessCodeField({disabled,expired,unlock}:{disabled:boolean;expired:boolean;unlock:(code:string,signal:AbortSignal)=>Promise<string>}) {
  const {i18n}=useTranslation(),ro=i18n.language.startsWith("ro");
  const [open,setOpen]=useState(false), [busy,setBusy]=useState(false);
  const [error,setError]=useState(""), [success,setSuccess]=useState("");
  const input=useRef<HTMLInputElement>(null),request=useRef<AbortController|null>(null);
  useEffect(()=>()=>{request.current?.abort();},[]);
  const label=ro?"Ai un cod de acces?":"Have an access code?";
  return <div>
    <button type="button" className="flex min-h-11 items-center gap-2 text-sm font-medium text-foreground/90"
      data-testid="ticket-access-toggle" aria-expanded={open} disabled={disabled || busy}
      onClick={()=>{setOpen(!open);setSuccess("");setError("");}}>
      <LockKeyhole size={15} aria-hidden/>{label}<ChevronDown size={16} aria-hidden className={open?"rotate-180":""}/>
    </button>
    {open&&<form autoComplete="off" className="flex flex-wrap gap-2" onSubmit={async e=>{
      e.preventDefault();
      const code=input.current?.value.trim();
      if(!code||request.current||disabled)return;
      const controller=new AbortController();
      request.current=controller;setBusy(true);setError("");
      try {
        const name=await unlock(code,controller.signal);
        setSuccess(name);setOpen(false);
      } catch(err){
        if(!controller.signal.aborted){
          setError(err instanceof ApiError && err.status===429
            ? (ro?"Prea multe încercări. Încearcă mai târziu.":"Too many attempts. Try again later.")
            : err instanceof ApiError && err.status<500
              ? (ro?"Cod invalid sau expirat.":"Invalid or expired code.")
              : (ro?"Nu am putut verifica acum. Reîncearcă.":"Could not verify the code. Try again."));
          input.current?.select();
        }
      } finally {request.current=null;setBusy(false);}
    }}>
      <input type="text" autoFocus ref={input} data-testid="ticket-access-code" disabled={disabled} readOnly={busy}
        required maxLength={128} autoComplete="off" spellCheck={false} autoCorrect="off" autoCapitalize="none" enterKeyHint="go"
        className="min-h-11 min-w-32 flex-1 rounded-xl border border-white/15 bg-white/5 px-3 text-base"
        placeholder={ro?"Cod de acces":"Access code"} aria-label={ro?"Cod de acces":"Access code"} aria-invalid={!!error}/>
      <ActionButton type="submit" data-testid="ticket-access-submit" disabled={busy || disabled}>
        {busy&&<Loader2 size={16} className="animate-spin" aria-hidden/>}{ro?"Deblochează":"Unlock"}
      </ActionButton>
    </form>}
    {error?<p role="alert" className="mt-2 text-sm text-red-300">{error}</p>:
      expired?<p role="status" className="text-sm text-amber-200">{ro?"Accesul a expirat. Introdu codul din nou.":"Access expired. Enter your code again."}</p>:
      success?<p role="status" className="text-sm text-emerald-300">{success} · {ro?"Deblocat":"Unlocked"}</p>:null}
  </div>;
}
