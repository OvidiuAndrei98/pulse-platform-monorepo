"use client";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useDataProvider } from "@/core/DataProviderContext";
import {api} from "./session";
import { apiRoot } from "@/core/apiRoot";
import { getAccessTokenSync } from "@/lib/native/sessionStorage";
import { parseErrorPage, type ErrorEntry } from "@packages/app-core/diagnostics/report";
import { diagnosticTitle, diagnosticFailure, diagnosticStack, groupDiagnosticReports } from '@packages/app-core/diagnostics/presentation';

export function ClientErrorsPanel({ initiallyOpen = false }: { initiallyOpen?: boolean }) {
  const { user, isAdmin } = useDataProvider(),
    { i18n } = useTranslation(),
    ro = i18n.language.startsWith("ro");
  const [open, setOpen] = useState(initiallyOpen),
    [platform, setPlatform] = useState(""),
    [version,versionFilter]=useState(""), [days,period]=useState(30), [loaded, setRows] = useState<ErrorEntry[]>([]),
    [cursor, setCursor] = useState(""),
    [busy, setBusy] = useState(false),
    [failed, setFailed] = useState(false);
  const epoch = useRef(0),
    abort = useRef<AbortController | null>(null),
    lock = useRef(false);
  const load = async (append = false) => {
    if (!isAdmin || !user || lock.current) return;
    const version = epoch.current,
      token = getAccessTokenSync();
    if (!token) return;
    lock.current = true;
    setBusy(true);
    setFailed(false);
    const controller = new AbortController();
    abort.current = controller;
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch(
        apiRoot +
          "/admin/client-errors?" +
          new URLSearchParams({ platform, cursor: append ? cursor : "" }),
        {
          signal: controller.signal,
          cache: "no-store",
          headers: { Authorization: "Bearer " + token },
        },
      );
      if (!response.ok) throw Error("Load failed");
      const data = parseErrorPage(await response.json());
      if (version !== epoch.current || getAccessTokenSync() !== token) return;
      setRows((old) =>
        append
          ? [
              ...old,
              ...data.items.filter(
                (item) => !old.some((row) => row.id === item.id),
              ),
            ]
          : data.items,
      );
      setCursor(data.nextCursor);
    } catch {
      if (version === epoch.current && getAccessTokenSync() === token)
        setFailed(true);
    } finally {
      clearTimeout(timer);
      if (version === epoch.current) {
        lock.current = false;
        setBusy(false);
      }
    }
  };
  useEffect(() => {
    epoch.current++;
    abort.current?.abort();
    lock.current = false;
    setRows([]);
    setCursor("");
    setBusy(false);
    setFailed(false);
    if (open && isAdmin) void load();
    return () => {
      epoch.current++;
      abort.current?.abort();
    };
  }, [open, platform, user?.properties.id, isAdmin]);
  if (!isAdmin) return null;
  const button =
    "rounded-full bg-white/10 px-4 py-2 text-sm disabled:opacity-50";
  const rows=loaded.filter(row=>(!version||row.appVersion===version.trim())&&Date.parse(row.receivedAt)>=Date.now()-days*86400000);
  const download = async () => {
    try{await api("inspect",{view:"errors",scope:"export"},AbortSignal.timeout(10000))}catch{setFailed(true);return}
    const url = URL.createObjectURL(
      new Blob(
        [
          JSON.stringify(
            { exportedAt: new Date().toISOString(), reports: rows },
            null,
            2,
          ),
        ],
        { type: "application/json" },
      ),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "spottr-errors.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <section className="space-y-4">
      <button type="button" className={button} onClick={() => setOpen(!open)}>
        {ro ? "Erori aplicație" : "Application errors"}
      </button>
      {open && (
        <>
          <p className="text-sm text-muted-foreground">
            {ro
              ? "Rapoarte tehnice din ultimele 30 de zile. Mesajele brute și datele personale sunt excluse."
              : "Technical reports from the last 30 days. Raw messages and personal data are excluded."}
          </p>
          <div className="flex flex-wrap gap-2">
            {["", "ios", "android", "web"].map((value) => (
              <button
                type="button"
                key={value}
                className={button + (platform === value ? " text-primary" : "")}
                onClick={() => setPlatform(value)}
              >
                {value || (ro ? "Toate" : "All")}
              </button>
            ))}
            <button
              type="button"
              disabled={busy}
              className={button}
              onClick={() => void load()}
            >
              {ro ? "Actualizează" : "Refresh"}
            </button>
          </div>
          <div className="flex flex-wrap gap-2"><input className="diagnostics-filter" aria-label={ro?"Versiune":"Version"} placeholder={ro?"Versiune exactă":"Exact version"} value={version} onChange={e=>versionFilter(e.target.value)}/>{[1,7,30].map(n=><button type="button" className={button} aria-pressed={days===n} key={n} onClick={()=>period(n)}>{days===n?"✓ ":""}{n}{ro?" z":" d"}</button>)}</div><small>{ro?"Filtre și export pentru rapoartele încărcate":"Filters and export apply to loaded reports"}</small>
          {busy && <p>{ro ? "Se încarcă…" : "Loading…"}</p>}
          {failed && (
            <p role="alert" className="text-red-300">
              {ro
                ? "Rapoartele nu au putut fi încărcate."
                : "Reports could not be loaded."}
            </p>
          )}
          {!busy && !failed && !rows.length && (
            <p>{ro ? "Nicio eroare raportată." : "No reported errors."}</p>
          )}
          {groupDiagnosticReports(rows).map(({ report: row, count }) => (
            <details key={row.id} className="rounded-2xl bg-white/5 p-4">
              <summary className="cursor-pointer">
                {!!row.simulation&&<span className="block break-all text-xs text-muted-foreground">{ro?'Simulator de test':'Test simulator'} · {row.simulation.scenario} · {row.simulation.step} · {row.simulation.runId}</span>}
                {diagnosticTitle(row, ro)}{row.nativeCrash ? '' : ` · ${row.screen}`}
                {!!row.failure && <span className="block text-xs text-muted-foreground">{diagnosticFailure(row, ro)}</span>}
                {!!row.errorCode && <span className="block text-xs text-muted-foreground">{ro ? 'Raportat de client' : 'Client reported'}: {row.errorSource} · {row.errorCode} · {row.safeMessage}</span>}
                {!!row.endpoint && <span className="block break-all text-xs text-muted-foreground">{row.httpMethod} · {row.endpoint}{row.requestId ? ` · Request ID: ${row.requestId}` : ''}</span>}
                {count > 1 && <span className="block text-xs text-primary">{ro ? `${count} apariții în rapoartele încărcate` : `${count} occurrences in loaded reports`}</span>}
                <span className="block text-xs text-muted-foreground">
                  {row.platform} · v{row.appVersion} ({row.buildVersion}) · OS{" "}
                  {row.osVersion} ·{" "}
                  {new Date(row.occurredAt).toLocaleString(
                    ro ? "ro-RO" : "en-GB",
                  )}
                </span>
              </summary>
              <div className="mt-3 space-y-2 text-xs text-muted-foreground">
                {!!row.breadcrumbs.length && <p>{row.breadcrumbs.join(" → ")}</p>}
                <pre className="whitespace-pre-wrap break-all">
                  {diagnosticStack(row, ro)}
                </pre>
                <p className="break-all">
                  ID: {row.id}
                  <br />
                  Fingerprint: {row.fingerprint}
                </p>
              </div>
            </details>
          ))}
          {cursor && (
            <button
              type="button"
              disabled={busy}
              className={button}
              onClick={() => void load(true)}
            >
              {ro ? "Mai multe" : "More"}
            </button>
          )}
          {!!rows.length && (
            <button type="button" className={button} onClick={download}>
              {ro
                ? "Exportă JSON (rapoartele încărcate)"
                : "Export JSON (loaded reports)"}
            </button>
          )}
        </>
      )}
    </section>
  );
}
