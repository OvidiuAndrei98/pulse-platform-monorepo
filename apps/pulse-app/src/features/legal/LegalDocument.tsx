"use client";

import Link from "next/link";
import { BackLink } from "@/components/BackLink";
import { usePathname } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { LegalSection } from '@packages/app-core/legal/types';
export type { LegalSection } from '@packages/app-core/legal/types';

export function LegalDocument({
  eyebrow,
  title,
  updatedAt,
  intro,
  sections,
  children,
}: {
  eyebrow: string;
  title: string;
  updatedAt: string;
  intro: string;
  sections: LegalSection[];
  children?: React.ReactNode;
}) {
  const { t } = useTranslation();
  const pathname = usePathname();
  return (
    <main className="mx-auto min-h-screen w-full max-w-3xl app-page-spacing pb-32 text-foreground">
      <div className="flex min-h-(--ui-layout-header-height) items-center justify-between gap-(--ui-layout-header-gap)">
        {pathname?.startsWith("/legal/") && (
          <BackLink href="/" className="flex min-h-11 items-center gap-2 text-sm text-muted-foreground transition hover:text-foreground">
            <ArrowLeft className="h-4 w-4" />{t("common.back")}
          </BackLink>
        )}
        <Link href="/" className="text-xs font-semibold text-primary transition hover:opacity-80">SPOTTR</Link>
      </div>
      <header className="mt-(--ui-layout-section-gap) border-b border-white/10 pb-(--ui-layout-section-gap)">
        <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-primary">{eyebrow}</p>
        <h1 className="mt-2 text-3xl font-semibold sm:text-4xl">{title}</h1>
        <p className="mt-4 max-w-2xl text-sm leading-6 text-muted-foreground">{intro}</p>
        <p className="mt-4 text-xs text-muted-foreground">{t("legal.lastUpdated", { date: updatedAt })}</p>
      </header>

      <article className="space-y-8 py-8">
        {sections.map((section) => (
          <section key={section.title}>
            <h2 className="text-lg font-semibold">{section.title}</h2>
            {section.paragraphs?.map((paragraph) => <p key={paragraph} className="mt-3 text-sm leading-6 text-muted-foreground">{paragraph}</p>)}
            {section.items && <ul className="mt-3 space-y-2 border-l border-primary/30 pl-4 text-sm leading-6 text-muted-foreground">{section.items.map((item) => <li key={item}>{item}</li>)}</ul>}
            {section.links && (
              <div className="mt-4 flex flex-wrap gap-3">
                {section.links.map((link) => (
                  <a
                    key={link.href}
                    href={link.href}
                    className="text-sm font-medium text-primary underline-offset-4 hover:underline"
                    {...(link.href.startsWith("http") ? { target: "_blank", rel: "noreferrer" } : {})}
                  >
                    {link.label}
                  </a>
                ))}
              </div>
            )}
          </section>
        ))}
      </article>
      {children}
    </main>
  );
}
