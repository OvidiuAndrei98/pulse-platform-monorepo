"use client";

import { useEffect, useState } from "react";
import { Check, CheckCircle2, ChevronDown, Copy, Link2, ScanLine } from "lucide-react";
import { useTranslation } from "react-i18next";
import { gateHistoryLimit, gateNameLimit, gateState, gateTime, type GateEntry } from "@packages/app-core/studio/gateAccess";
import { ActionButton } from "@/components/ui/ActionButton";
import { TicketQrCode } from "@/components/tickets/TicketQrCode";
import { StudioWhen } from "./StudioWhen";
import s from "./gateAccess.module.css";

type Props = {
  editable: boolean;
  busy: boolean;
  valid: boolean;
  disabled: boolean;
  label: string;
  start: string;
  end: string;
  link: string;
  opening?: string;
  closing?: string;
  invalidClock: boolean;
  copied: boolean;
  entries: GateEntry[];
  onLabel(value: string): void;
  onStart(value: string): void;
  onEnd(value: string): void;
  onCreate(): void;
  onCopy(): void;
  onReset(): void;
  onRevoke(item: GateEntry): void;
};

export function GateAccess(props: Props) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: "studioFlow" });
  const [shown, show] = useState(false);
  useEffect(() => {
    show(false);
    const hide = () => { if (document.hidden) show(false); };
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, [props.link]);
  const { busy, label, start, end, copied } = props;

  if (props.link) return <div className={s.content}>
    <div role="status" className={s.ready}>
      <CheckCircle2 size={30} aria-hidden />
      <h3>{t("gateReady")}</h3>
      <strong>{label.trim()}</strong>
      <p>{gateTime(i18n.language, start, end, true)}</p>
    </div>
    <p>{t("gateOnce")}</p>
    <ActionButton tone="secondary" aria-expanded={shown} data-testid="studio-gateQR" onClick={()=>show(!shown)}>
      {t(shown ? "gateQRHide" : "gateQR")}
    </ActionButton>
    {shown && <div className={s.staffCode}>
      <strong>{t("gateOnly")}</strong>
      <TicketQrCode value={props.link} size={208} alt={t("gateOnly")}/>
    </div>}
    <ActionButton size="large" data-testid={copied ? "studio-gateCopied" : "studio-gateCopy"}
      onClick={props.onCopy} disabled={busy}>
      {copied ? <Check size={18} /> : <Copy size={18} />}{t(copied ? "gateCopied" : "gateCopy")}
    </ActionButton>
    <ActionButton tone="ghost" data-testid="gate-new" onClick={props.onReset} disabled={busy}>{t("gateNew")}</ActionButton>
  </div>;

  return <div className={s.content}>
    {props.editable && <div className={s.fields}>
      <label>{t("gateLabel")}
        <input value={label} maxLength={gateNameLimit} autoComplete="off" placeholder={t("gateExample")}
          data-testid="studio-gate-title" disabled={busy} onChange={event => props.onLabel(event.target.value)} />
      </label>
      <p>{t("editor.zone")}{props.opening && props.closing && <> · {t("editor.program")} {gateTime(i18n.language,props.opening,props.closing,true)}<br/>{t("gatePrep")}</>}</p>
      <StudioWhen id="gateFrom" label={t("gateFrom")} value={start} disabled={busy} onChange={props.onStart} />
      <StudioWhen id="gateUntil" label={t("gateUntil")} value={end} disabled={busy} onChange={props.onEnd} />
      {!props.valid && <p role="alert">{t(props.invalidClock ? "editor.dst" : "gateTimeError")}</p>}
      <div className={s.scope}>
        <ScanLine size={21} aria-hidden />
        <div><strong>{t("gateSummary")}</strong><p>{t("gateHint")}</p></div>
      </div>
      <ActionButton type="button" onClick={props.onCreate} size="large" data-testid="studio-gateMake" busy={busy}
        disabled={props.disabled || !label.trim() || !props.valid}>
        {!busy && <Link2 size={19} aria-hidden />}{t("gateMake")}
      </ActionButton>
    </div>}
    {props.entries.length > 0 && <GateHistory {...props} />}
  </div>;
}

import { gateLabel } from "@packages/app-core/studio/phoneEvent";
import { useStudioDesktop } from "./useStudioDesktop";
export function GateHistory({ entries, onRevoke, busy }: Pick<Props, "entries" | "onRevoke" | "busy">) {
  const desktop=useStudioDesktop();
  const { t, i18n } = useTranslation(undefined, { keyPrefix: "studioFlow" });
  const [expanded, setExpanded] = useState(false);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return <section className={s.history} data-testid="gate-history">
    <h3>{t("gateHistory")} <span>{entries.length}</span></h3>
    <ul>
      {(expanded ? entries : entries.slice(0, gateHistoryLimit)).map(item => {
        const state = gateState(item, now);
        return <li key={item.id}>
          <div>
            <div className={s.title}>
              <strong>{desktop?item.label:gateLabel(item,entries)}</strong>
              <span className={s.status} data-state={state}>{t(state)}</span>
            </div>
            <p>{gateTime(i18n.language, item.startsAt, item.endsAt, true)}</p>
          </div>
          {(state === "gateActive" || state === "gateScheduled") &&
            <ActionButton tone="ghost" className={s.remove} data-testid="studio-access" disabled={busy}
              aria-label={t("memberRevoke") + " · " + (desktop?item.label:gateLabel(item,entries))} onClick={() => onRevoke(item)}>
              {t("memberRevoke")}
            </ActionButton>}
        </li>;
      })}
    </ul>
    {entries.length > gateHistoryLimit && <ActionButton tone="ghost" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      {t(expanded ? "gateLess" : "gateMore")}<ChevronDown size={16} aria-hidden />
    </ActionButton>}
  </section>;
}
