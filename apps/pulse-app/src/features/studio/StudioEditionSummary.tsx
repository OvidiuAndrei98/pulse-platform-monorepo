"use client";

import Link from "next/link";
import { CalendarDays, ChevronRight, MicVocal, Pencil, Ticket, TicketCheck } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { EditionSection, EditionSummary } from "@packages/app-core/studio/editionSummary";
import type { Event } from "@/core/DataProvider";
import tool from "./tool.module.css";
import { StudioEventImage } from "./StudioEventImage";
import s from "./editionSummary.module.css";

type Props = {
  event: Event;
  section: EditionSection;
  summary: EditionSummary;
  edit?: string;
};

export function StudioEditionSummary({ event, section, summary, edit }: Props) {
  const { t } = useTranslation(undefined, { keyPrefix: "studioFlow" });
  const tickets = section === "tickets";
  const Icon = tickets ? Ticket : MicVocal;
  const EditIcon = tickets ? TicketCheck : Pencil;
  const metrics = summary.metrics && (
    <dl className={s.metrics}>
      {summary.metrics.map(([label, value]) => <div key={label}>
        <dt>{label}</dt><dd>{value}</dd>
      </div>)}
    </dl>
  );
  return (
    <div className={s.summary} data-testid={"studio-summary-" + section} data-section={section}>
      {summary.poster && (
        <div className={tool.poster + " " + s.cover}>
          <StudioEventImage src={event.bannerUrl} />
          <strong>{event.title}</strong>
          <p>{summary.poster}</p>
        </div>
      )}
      {tickets && metrics}
      {summary.heading && <h2 className={s.heading}>{summary.heading}</h2>}
      {section === "overview" && (
        <div className={s.about}>
          {summary.metadata && <p className={s.metadata}>{summary.metadata}</p>}
          {summary.description && <p>{summary.description}</p>}
        </div>
      )}
      {!tickets && metrics}
      {!!summary.rows?.length && (
        <ul className={s.rows}>
          {summary.rows.map((row, i) => {
            const body = <>
              <Icon size={21} strokeWidth={1.8} />
              <span className={s.contents}>
                <span><strong>{row.name}</strong>{row.caption && <small>{row.caption}</small>}</span>
                {row.value && <span className={s.value}>{row.value}</span>}
                {row.details && <ChevronRight size={16} />}
              </span>
            </>;
            return <li key={row.id ?? i}>
              {row.details ? <details>
                <summary className={s.row}>{body}</summary>
                <p>{row.details}</p>
              </details> : <div className={s.row}>{body}</div>}
            </li>;
          })}
        </ul>
      )}
      {summary.sales && (
        <div className={s.sales}>
          <CalendarDays size={21} />
          <div><strong>{t("summary.sales")}</strong><p>{summary.sales}</p></div>
        </div>
      )}
      {summary.note && <p className={s.note}>{summary.note}</p>}
      {edit && (
        <div className={s.footer}>
          <Link className={tool.action} data-testid="studio-summary-edit" href={edit}>
            <EditIcon size={20} />{summary.action}
          </Link>
        </div>
      )}
    </div>
  );
}
