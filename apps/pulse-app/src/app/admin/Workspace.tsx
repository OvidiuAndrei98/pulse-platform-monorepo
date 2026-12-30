"use client";
import {
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useState,
  Suspense,
  useRef,
} from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  RotateCw,
  SlidersHorizontal,
  ArrowUpRight,
  AlertTriangle,
  Radio,
  ArrowLeft,
} from "lucide-react";
import { adminHref } from "@packages/app-core/admin/navigation";
import {
  actions,
  fields,
  filters,
  idOK,
  links,
  label,
  ConsoleModel,
  formatValue,
  rowTitle,
  captions,
  urgent,
  type Row,
  type Filter,
  type Field,
} from "@packages/app-core/admin/console";
import { api, Session } from "./session";

export default function Workspace() {
  return (
    <Suspense>
      <Console />
    </Suspense>
  );
}
function Console() {
  const { section, user, ro, access, lists } = useContext(Session)!;
  const id = useSearchParams().get("id") || undefined;
  const [, render] = useReducer((v) => v + 1, 0);
  const m = useMemo(
    () =>
      new ConsoleModel(
        api,
        access,
        user,
        render,
        (!id && lists.get(section)?.filter) || {
          view: section,
          id: idOK(id) ? id : undefined,
        },
        () => globalThis.navigator?.onLine === false,
      ),
    [access, user, section, id, lists],
  );
  useEffect(() => {
    if (!id || idOK(id)) {
      if (section !== "search") void m.send();
    }
    const timer = setInterval(() => render(), 30000);
    return () => {
      clearInterval(timer);
      if (!id && section !== "search" && m.data)
        lists.set(section, { filter: m.state, y: m.position });
      m.dispose();
    };
  }, [m, section, id, lists]);
  useEffect(() => {
    if (id || section === "search" || !m.data) return;
    const y = lists.get(section)?.y || 0;
    if (y > 0 && m.position === 0)
      window.scrollTo({ top: y, behavior: "instant" });
    const save = () => {
      m.position = window.scrollY;
    };
    window.addEventListener("scroll", save, { passive: true });
    return () => window.removeEventListener("scroll", save);
  }, [m, section, id, lists, !!m.data]);
  if (id && !idOK(id)) return <p role="alert">{label("denied", ro)}</p>;
  return <Screen key={section + id} m={m} ro={ro} />;
}
function Input({
  field,
  value,
  set,
  ro,
  all = false,
}: {
  field: Field;
  value?: string;
  set: (value: string) => void;
  ro: boolean;
  all?: boolean;
}) {
  const { key, choices } = field;
  return (
    <label>
      {label(key, ro)}
      {choices ? (
        <select value={value || ""} onChange={(e) => set(e.target.value)}>
          <option value="">{all ? label("all", ro) : "—"}</option>
          {choices.map((v) => (
            <option key={v} value={v}>
              {label(v, ro)}
            </option>
          ))}
        </select>
      ) : (
        <input
          type={["start", "end"].includes(key) ? "date" : "text"}
          autoComplete="off"
          maxLength={300}
          value={value || ""}
          onChange={(e) => set(e.target.value)}
        />
      )}
    </label>
  );
}
function Screen({ m, ro }: { m: ConsoleModel; ro: boolean }) {
  const t = (s: string) => label(s, ro),
    f = m.state,
    d = m.data,
    details = !!f.id,
    c = m.command;
  const [query, update] = useState<Filter>(f),
    [chosen, choose] = useState<Row>();
  const form = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (c) form.current?.showModal();
    else form.current?.close();
  }, [c]);
  const filterFields = details ? [] : filters(f.view);
  const selected = d?.rows.find(
    (r) => r.id === chosen?.id && r.kind === chosen.kind,
  );
  function record(r: Row, compact = false) {
    const destinations = links(r, m.access);
    const buttons = actions(r, m.access, m.user);
    const facts = r.facts || [];
    return (
      <article
        className="ops-row"
        data-urgent={urgent(r)}
        data-selected={selected === r}
      >
        <div className="ops-flex">
          <div className="ops-grow">
            <h3>
              {urgent(r) && (
                <AlertTriangle size={17} aria-label={t(r.severity!)} />
              )}{" "}
              {rowTitle(r, ro)}
            </h3>
            <small>{captions(r, ro)}</small>
          </div>
          {compact && facts.length > 1 && (
            <button className="ops-detail" onClick={() => choose(r)}>
              {t("details")}
            </button>
          )}
        </div>
        <dl>
          {facts.slice(0, compact ? 2 : undefined).map((v, i) => (
            <div key={i}>
              <dt>{t(v.key)}</dt>
              <dd>{formatValue(v.key, v.value, ro)}</dd>
            </div>
          ))}
        </dl>
        {(buttons.length > 0 || destinations.length > 0) && (
          <div className="ops-flex">
            {buttons.map((action) => (
              <button
                key={action}
                disabled={!m.canWrite}
                className={action === "claim" ? "ops-primary" : "ops-light"}
                onClick={() => m.start(r, action)}
              >
                {t(action)}
              </button>
            ))}
            {destinations.map(({ section, id }) => (
              <Link
                className="ops-link"
                href={
                  adminHref(section) +
                  (section === "organizers" && id ? "/view" : "") +
                  (id ? "?id=" + id : "")
                }
                key={section}
              >
                {t(section)}
                <ArrowUpRight size={14} />
              </Link>
            ))}
          </div>
        )}
      </article>
    );
  }
  return (
    <div className="ops-screen">
      <div className="ops-flex">
        <div className="ops-grow">
          <h1>{t(f.view)}</h1>
          {d && (
            <small>
              {t("checked")} · {formatValue("", d.checkedAt, ro)} ·
              Europe/Bucharest
            </small>
          )}
        </div>
        {f.view === "reports" && m.access.permissions.includes("export") && (
          <button
            className="ops-light"
            disabled={!m.canWrite}
            onClick={() =>
              void m.send(undefined, async (csv) => {
                const link = document.createElement("a");
                const url = URL.createObjectURL(
                  new Blob([csv], { type: "text/csv;charset=utf-8" }),
                );
                link.href = url;
                link.download = "spottr.csv";
                link.click();
                setTimeout(() => URL.revokeObjectURL(url), 2000);
              })
            }
          >
            {t("export")}
          </button>
        )}
        {details && (
          <Link className="ops-light" href={locationPath(f.view)}>
            <ArrowLeft size={16} />
            {t("back")}
          </Link>
        )}
        {f.view !== "search" && (
          <button
            className="ops-light"
            aria-label={t("refresh")}
            disabled={m.busy}
            onClick={() => void m.send()}
          >
            <RotateCw size={17} />
          </button>
        )}
      </div>
      {f.view === "search" && (
        <form
          className="ops-flex"
          onSubmit={(e) => {
            e.preventDefault();
            m.filter({ term: query.term?.trim() });
          }}
        >
          <input
            autoComplete="off"
            className="ops-grow"
            type="search"
            aria-label={t("lookup")}
            placeholder={t("lookup")}
            value={query.term || ""}
            maxLength={150}
            onChange={(e) => update({ ...query, term: e.target.value })}
          />
          <button
            className="ops-primary"
            disabled={m.busy || !query.term?.trim()}
          >
            {t("search")}
          </button>
        </form>
      )}
      {!!filterFields.length && (
        <details className="ops-filters">
          <summary>
            <SlidersHorizontal size={16} />
            {t("filter")}
          </summary>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              m.position = -1;
              m.filter({ ...query, page: 0 });
              e.currentTarget.closest("details")?.removeAttribute("open");
            }}
          >
            {filterFields.map((field) => (
              <Input
                field={field}
                key={field.key}
                value={String(query[field.key as keyof Filter] || "")}
                set={(v) => update({ ...query, [field.key]: v })}
                ro={ro}
                all
              />
            ))}
            <button className="ops-primary" disabled={m.busy}>
              {t("apply")}
            </button>
          </form>
        </details>
      )}
      {m.error && <p role="alert">{t(m.error)}</p>}
      {m.busy && <p role="status">{t("loading")}</p>}
      {m.notice && <p role="status">{t(m.notice)}</p>}
      {d && !m.fresh && <p role="alert">{t("stale")}</p>}
      {d?.heartbeat && (
        <small>
          {t("heartbeat")} · {formatValue("", d.heartbeat, ro)}
        </small>
      )}
      {d?.unavailable?.map((v) => (
        <small key={v} className="ops-note">
          <Radio size={16} />
          {t(v)}
        </small>
      ))}
      {d && !d.rows.length && !m.busy && (
        <p className="ops-empty">{t("empty")}</p>
      )}
      <div className={selected ? "ops-split" : ""}>
        <div>
          {d?.rows.map((r, i) => (
            <div key={r.kind + r.id + i}>
              {d.rows[i - 1]?.kind !== r.kind && (
                <h2>{t(r.kind === "event" ? "events" : r.kind)}</h2>
              )}
              {record(
                r,
                !details &&
                  ![
                    "overview",
                    "reports",
                    "summary",
                    "rules",
                    "controls",
                  ].includes(f.view),
              )}
            </div>
          ))}
        </div>
        {selected && (
          <div className="ops-panel">
            <button className="ops-light" onClick={() => choose(undefined)}>
              {t("back")}
            </button>
            {record(selected)}
          </div>
        )}
      </div>
      {((f.page || 0) > 0 || d?.more) && (
        <div className="ops-flex">
          <button
            className="ops-light"
            disabled={m.busy || !f.page}
            onClick={() => m.filter({ page: (f.page || 0) - 1 })}
          >
            {t("previous")}
          </button>
          {(f.page || 0) + 1}
          <button
            className="ops-light"
            disabled={m.busy || !d?.more}
            onClick={() => m.filter({ page: (f.page || 0) + 1 })}
          >
            {t("moreResults")}
          </button>
        </div>
      )}
      <dialog
        ref={form}
        onCancel={(e) => {
          e.preventDefault();
          if (!m.busy) m.change();
        }}
      >
        {c && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void m.send(c);
            }}
          >
            <h2>{t(c.action)}</h2>
            <small>
              {t(m.access.environment)} · {c.id}
            </small>
            {m.preview && record(m.preview)}
            {fields(c, m.access).map((field) => (
              <Input
                key={field.key}
                ro={ro}
                field={field}
                value={String(
                  c.options?.[field.key] ??
                    (c[field.key as keyof typeof c] || ""),
                )}
                set={(v) =>
                  m.change(
                    ["value", "reason", "until"].includes(field.key)
                      ? { ...c, [field.key]: v }
                      : { ...c, options: { ...c.options, [field.key]: v } },
                  )
                }
              />
            ))}
            <div className="ops-flex">
              <button
                type="button"
                className="ops-light"
                disabled={m.busy}
                onClick={() => m.change()}
              >
                {t("cancel")}
              </button>
              <button disabled={!m.canWrite} className="ops-primary">
                {t(c.action === "preview" ? "preview" : "confirm")}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </div>
  );
}
function locationPath(view: string) {
  return view === "overview" ? "/admin" : "/admin/" + view;
}
