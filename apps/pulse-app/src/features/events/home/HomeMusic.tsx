"use client";

import { AudioLines, Check, Disc3, Drum, Guitar, Headphones, Mic2, Music2, Piano, Radio, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { defaultHomeGenres, homeGenres, validHomeGenres } from "@packages/app-core/events/localHome";
import { filterOptionLabel } from "@packages/app-core/events/discoveryFilters";
import { ActionButton } from "@/components/ui/ActionButton";
import { Drawer, DrawerContent, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import type { User } from "@/core/DataProvider";
import { useCachedClientQuery } from "@/lib/useCachedClientQuery";
import s from "../filters/discoveryFilters.module.css";
import { homeShortcut } from "./shortcuts";
import { readHomeValue } from "./deviceStorage";

const initialGenres = defaultHomeGenres();

export function useHomeMusic(user?: User, loading = false) {
  const query = useCachedClientQuery<string[] | null>(loading ? null : "home-genres:" + (user?.properties.id || "guest"), async () => {
    if (user) return user.getHomeGenres();
    const raw: unknown = JSON.parse(readHomeValue("spottr:guest-home-genres", "localStorage") || "[]");
    if (!Array.isArray(raw) || !raw.every(value => typeof value === "string")) throw new Error("INVALID_HOME_GENRES");
    return raw;
  }, null);
  const genres = query.data?.length ? query.data : initialGenres;
  const save = async (draft: string[]) => {
    if (!validHomeGenres(draft)) throw new Error("INVALID_HOME_GENRES");
    let stored = draft;
    if (user) stored = await user.saveHomeGenres(draft);
    else localStorage.setItem("spottr:guest-home-genres", JSON.stringify(draft));
    query.setData(() => stored);
  };
  return { genres, pending: loading || query.pending || query.data === null && !query.error, error: query.error, retry: query.retry, save };
}

const icons = { TECHNO: AudioLines, HOUSE: Disc3, "HIP-HOP": Mic2, "DRUM & BASS": Drum, POP: Headphones, ROCK: Guitar, JAZZ: Piano, LATIN: Radio };
export function HomeMusic({ music, city, open, onOpenChange }: {
  music: ReturnType<typeof useHomeMusic>; city: string | null; open: boolean; onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<(string | null)[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const target = Math.min(4, homeGenres.length);
  const chosen = draft.filter((genre): genre is string => !!genre);
  const known = (value: string) => homeGenres.some(genre => genre === value);
  const changeOpen = (next: boolean) => {
    if (saving) return;
    if (next) { setError(false); setDraft(Array.from({ length: target }, (_, i) => known(music.genres[i] || "") ? music.genres[i]! : null)); }
    onOpenChange(next);
  };
  const save = async () => {
    if (saving || !validHomeGenres(chosen)) return;
    setSaving(true); setError(false);
    try { await music.save(chosen); onOpenChange(false); }
    catch { setError(true); }
    finally { setSaving(false); }
  };
  const toggle = (id: string) => {
    const next = [...draft], index = next.indexOf(id);
    if (index >= 0) next[index] = null;
    else if (next.includes(null)) next[next.indexOf(null)] = id;
    setDraft(next); setError(false);
  };
  return <section className="app-page-gutter mx-auto mt-6 max-w-7xl" data-home-section="music">
    <Drawer open={open} onOpenChange={changeOpen} historyBack autoFocus>
      <div className="flex items-center justify-between gap-3"><h2 className="text-lg font-semibold">{t("localHome.music")}</h2>
        <DrawerTrigger asChild><button type="button" className="min-h-11 text-sm font-semibold text-primary" disabled={music.pending || !!music.error}>{t("localHome.edit")}</button></DrawerTrigger>
      </div>
      {music.error ? <RequestError onRetry={music.retry}/> : music.pending ? <RequestProgress label={t("common.loading")} /> : <>
        {!validHomeGenres(music.genres) && <p className="mb-2 text-sm text-muted-foreground">{t("localHome.invalidGenres")}</p>}
        <div className="grid grid-cols-2 max-[18rem]:grid-cols-1 gap-3 sm:grid-cols-4">
          {music.genres.filter(known).map((genre, index) => {
            const Icon = icons[genre as keyof typeof icons] || Music2;
            const colors = ["bg-[#351c34] text-[#faabd3]", "bg-[#202b46] text-[#a2bffa]", "bg-[#3b2621] text-[#f9b491]", "bg-[#21342e] text-[#a1d9ba]"];
            const cls = "relative isolate flex min-h-20 items-end overflow-hidden rounded-[20px] p-3.5 text-left text-base font-bold " + colors[index % 4];
            const content = <><Icon aria-hidden strokeWidth={1.4} className="absolute right-2 top-1 -z-10 size-16 rotate-[-12deg] opacity-30"/><span className="relative text-white">{t(filterOptionLabel(genre))}</span></>;
            return city ? <Link key={genre} href={homeShortcut(city, "genre", genre)} className={cls}>{content}</Link> : <div key={genre} className={cls}>{content}</div>;
          })}
        </div></>}
      <DrawerContent showHandle={false} aria-describedby={undefined} className={s.sheet} overlayProps={{ className: s.backdrop }}>
        <div className={s.handle} aria-hidden/><header className={s.header}><DrawerTitle className={s.title}>{t("localHome.genresTitle")}</DrawerTitle>
          <button type="button" className={s.close} aria-label={t("common.close")} onClick={() => changeOpen(false)}><X size={18}/></button>
        </header>
        <div className={s.body}><p className="mb-3 text-sm text-muted-foreground">{t("localHome.selected", {count: chosen.length, total: target})}</p>
          <div className={s.chips}>{homeGenres.map(id => <button key={id} type="button" className={s.chip} aria-pressed={chosen.includes(id)} disabled={saving || !chosen.includes(id) && chosen.length >= target} onClick={() => toggle(id)}>
            <Check size={14} className={chosen.includes(id) ? "" : s.invisible} />{t(filterOptionLabel(id))}</button>)}</div></div>
        <footer className={s.footer}>{error && <p role="alert">{t("localHome.saveError")}</p>}
          <ActionButton type="button" className={s.apply} disabled={saving || !validHomeGenres(chosen)} onClick={save}>{t(saving ? "common.loading" : "common.save")}</ActionButton>
        </footer>
      </DrawerContent>
    </Drawer>
  </section>;
}

