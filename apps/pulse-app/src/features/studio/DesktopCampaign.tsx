"use client";

import type { ReactNode } from "react";
import { ChevronRight, Eye, MousePointerClick, Percent } from "lucide-react";
import type { CampaignReceipt } from "@packages/app-core/dashboard/financialStudio";
import ledger from "./desktopLedger.module.css";
import s from "./campaign.module.css";

const indicators = [Eye, MousePointerClick, Percent];

function Details({ title, rows, children }: { title: string; rows: string[][]; children?: ReactNode }) {
  return <section className={s.panel}>
    <h2>{title}</h2>
    <dl>{rows.map(([label, value]) => <div key={label}>
      <dt>{label}</dt><dd>{value}</dd>
    </div>)}</dl>
    {children}
  </section>;
}

export function DesktopCampaign({ data, image, back, children }: {
  data: CampaignReceipt;
  image?: string | null;
  back: () => void;
  children: ReactNode;
}) {
  return <div data-testid="studio-campaign-detail" className={s.detail}>
    <header>
      <button type="button" onClick={back} data-testid="studio-campaign-back">
        {data.parent}<ChevronRight size={17} aria-hidden />
      </button>
      <h1>{data.title}</h1>
      <span className={ledger.status} data-state={data.status}>{data.statusLabel}</span>
    </header>
    <div className={s.grid}>
      {image && <div className={s.art}><img alt="" src={image} /></div>}
      <section className={s.panel + " " + s.results}>
        <h2>{data.results}</h2>
        {data.pending ? <p role="status">{data.pending}</p> :
          <dl>{data.metrics.map(({ label, value, hint }, index) => {
            const Icon = indicators[index];
            return <div key={label}>
              <dt>{Icon && <Icon aria-hidden size={17} />}{label}</dt>
              <dd>{value}{hint && <small>{hint}</small>}</dd>
            </div>;
          })}</dl>}
      </section>
      <Details title={data.caption} rows={data.offer} />
      <Details title={data.billingTitle} rows={data.billing}>{children}</Details>
    </div>
  </div>;
}
