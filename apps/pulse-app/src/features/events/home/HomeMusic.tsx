"use client";

import { AudioLines, Check, Disc3, Drum, Guitar, Headphones, Mic2, Music2, Piano, Radio, X } from "lucide-react";
import { motion, useReducedMotion } from "framer-motion";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { defaultHomeGenres, homeGenres } from "@packages/app-core/events/localHome";
import {
  chooseHomeLargeGenre, confirmHomeGenreSave, createHomeGenreDraft, homeGenreUpdate, HomeGenreSaveUnconfirmed, readHomeGenres,
  resolveLargeGenre, sameHomeGenres, toggleHomeGenre, type HomeGenrePreferences, type HomeGenreUpdate,
} from "@packages/app-core/events/homeGenrePreferences";
import { filterOptionLabel } from "@packages/app-core/events/discoveryFilters";
import { ActionButton } from "@/components/ui/ActionButton";
import { Drawer, DrawerContent, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import type { User } from "@/core/DataProvider";
import { useCachedClientQuery } from "@/lib/useCachedClientQuery";
import { getAccessTokenSync } from "@/lib/native/sessionStorage";
import sheet from "../filters/discoveryFilters.module.css";
import s from "./HomeMusic.module.css";
import { homeShortcut } from "./shortcuts";
import { readHomeValue } from "./deviceStorage";

const guestKey = "spottr:guest-home-genres";
const fallbackGenres = defaultHomeGenres();

export function useHomeMusic(user?: User, loading = false) {
  const guest = () => readHomeGenres(JSON.parse(readHomeValue(guestKey, "localStorage") ?? "[]"));
  const query = useCachedClientQuery<HomeGenrePreferences | null>(loading ? null : "home-genres:" + (user?.properties.id || "guest"),
    () => user ? user.getHomeGenres() : Promise.resolve(guest()), null);
  const save = async (update: HomeGenreUpdate) => {
    const token = getAccessTokenSync();
    const assertSession = () => {
      if (token !== getAccessTokenSync() || Boolean(user) !== Boolean(token)) throw new Error("HOME_ACCOUNT_CHANGED");
    };
    assertSession();
    const stored = user ? await confirmHomeGenreSave(update, () => user.saveHomeGenres(update), () => {
      assertSession();
      return user.getHomeGenres();
    }) : update;
    if (!user) localStorage.setItem(guestKey, JSON.stringify(stored));
    assertSession();
    query.setData(() => stored);
    return stored;
  };
  return { preferences: query.data, genres: query.data?.genres ?? fallbackGenres, pending: loading || query.pending, error: query.error, retry: query.retry, save };
}

const icons = { TECHNO: AudioLines, HOUSE: Disc3, "HIP-HOP": Mic2, "DRUM & BASS": Drum, POP: Headphones, ROCK: Guitar, JAZZ: Piano, LATIN: Radio };
const palettes: Record<string, string> = {
  TECHNO: "bg-[#351c34] text-[#faabd3]", HOUSE: "bg-[#202b46] text-[#a2bffa]",
  "HIP-HOP": "bg-[#3b2621] text-[#f9b491]", "DRUM & BASS": "bg-[#21342e] text-[#a1d9ba]",
  TRANCE: "bg-[#1d293b] text-[#93acca]", HARDSTYLE: "bg-[#35232b] text-[#c38ea7]",
  POP: "bg-[#322430] text-[#d2a3c4]", ROCK: "bg-[#332825] text-[#c2a494]",
  INDIE: "bg-[#252d25] text-[#b0bba0]", JAZZ: "bg-[#332c21] text-[#cdb791]",
};

export function HomeMusic({ music, city, open, onOpenChange }: {
  music: ReturnType<typeof useHomeMusic>; city: string | null; open: boolean; onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const reduced = useReducedMotion();
  const [initial, setInitial] = useState<HomeGenrePreferences | null>(null);
  const [draft, setDraft] = useState({ genres: [] as string[], largeGenreId: null as string | null });
  const [saving, setSaving] = useState(false);
  const [confirmed, setConfirmed] = useState<HomeGenrePreferences | null>(null);
  const [error, setError] = useState<"saveError" | "saveUnknown" | null>(null);
  const [atLimit, setAtLimit] = useState(false);
  const inFlight = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const { preferences } = music;

  // The committed cache is the source for both the title and the cards.
  useEffect(() => {
    if (!confirmed || !sameHomeGenres(preferences, confirmed)) return;
    onOpenChange(false);
    setConfirmed(null);
    inFlight.current = false;
    setSaving(false);
  }, [confirmed, preferences, onOpenChange]);

  const changeOpen = (next: boolean) => {
    if (inFlight.current) return;
    if (next) {
      if (!preferences) return;
      setInitial(preferences);
      setDraft(createHomeGenreDraft(preferences));
      setError(null);
      setAtLimit(false);
    }
    onOpenChange(next);
  };
  const update = initial && homeGenreUpdate(draft, initial);
  const save = async () => {
    if (inFlight.current || !update) return;
    inFlight.current = true;
    setSaving(true); setError(null); setAtLimit(false);
    try { setConfirmed(await music.save(update)); }
    catch (failure) {
      setError(failure instanceof HomeGenreSaveUnconfirmed ? "saveUnknown" : "saveError");
      inFlight.current = false; setSaving(false);
    }
  };
  const toggle = (id: string) => {
    if (!initial || inFlight.current) return;
    setAtLimit(draft.genres.length === 4 && !draft.genres.includes(id));
    setDraft(value => toggleHomeGenre(value, initial, id));
    setError(null);
  };
  const large = resolveLargeGenre(draft);
  const display = preferences && createHomeGenreDraft(preferences);
  const featured = display && resolveLargeGenre(display);
  const arranged = featured ? [...display!.genres.filter(id => id !== featured), featured] : display?.genres ?? [];

  return <section className="app-page-gutter mx-auto mt-6 max-w-7xl" data-home-section="music">
    <Drawer open={open} onOpenChange={changeOpen} dismissible={!saving} historyBack autoFocus>
      <div className="flex items-center justify-between gap-3"><h2 className="text-lg font-semibold">{t(preferences?.customized ? "localHome.yourGenres" : "localHome.music")}</h2>
        <DrawerTrigger asChild><button ref={trigger} type="button" className="min-h-11 text-sm font-semibold text-primary" disabled={!preferences}>{t("localHome.edit")}</button></DrawerTrigger>
      </div>
      {music.error ? <RequestError onRetry={music.retry}/> : music.pending ? <RequestProgress label={t("common.loading")} /> : <>
        {display && display.genres.length !== preferences?.genres.length && <p className="mb-2 text-sm text-muted-foreground">{t("localHome.invalidGenres")}</p>}
        <div className={s.tiles} data-genre-count={arranged.length}>
          {arranged.map(genre => {
            const Icon = icons[genre as keyof typeof icons] || Music2;
            const cls = s.tile + " " + (palettes[genre] ?? "bg-zinc-800 text-zinc-300");
            const content = <><Icon aria-hidden strokeWidth={1.4} className="absolute right-2 top-1 -z-10 size-16 rotate-[-12deg] opacity-30"/><span className="relative line-clamp-2 text-white">{t(filterOptionLabel(genre))}</span></>;
            return <motion.div key={genre} layout={reduced ? false : "position"} initial={reduced ? false : { opacity: 0 }}
              animate={{ opacity: 1 }} transition={{ duration: reduced ? 0 : .25 }} data-home-genre={genre} data-featured={genre === featured || undefined}>
              {city ? <Link href={homeShortcut(city, "genre", genre)} className={cls}>{content}</Link> : <div className={cls}>{content}</div>}
            </motion.div>;
          })}
        </div></>}
      <DrawerContent showHandle={false} aria-describedby={undefined} className={sheet.sheet + " " + s.editor}
        overlayProps={{ className: sheet.backdrop }} onCloseAutoFocus={event => {
          event.preventDefault();
          trigger.current?.focus();
        }}>
        <div className={sheet.handle} aria-hidden/><header className={sheet.header}><DrawerTitle className={sheet.title}>{t("localHome.genresTitle")}</DrawerTitle>
          <button type="button" className={sheet.close} aria-label={t("common.close")} disabled={saving} onClick={() => changeOpen(false)}><X size={18}/></button>
        </header>
        <div className={s.guide}>
          <div className="flex flex-wrap justify-between gap-x-3"><span className="font-semibold">{t("localHome.chooseGenres")}</span>
            <span className="text-muted-foreground">{t("localHome.selected", { count: draft.genres.length })}</span></div>
          <p role="status">{atLimit ? t("localHome.maximumGenres") : draft.genres.length < 2 ? t("localHome.minimumGenres") : ""}</p>
        </div>
        <div className={sheet.body + " " + s.scroll} data-genre-catalog>
          <div className={s.options}>{homeGenres.map(id => <button key={id} type="button" className={s.option} role="checkbox"
            aria-checked={draft.genres.includes(id)} disabled={saving} onClick={() => toggle(id)} data-genre-option={id}>
            <span>{t(filterOptionLabel(id))}</span><Check size={16} aria-hidden />
          </button>)}</div>
          {large && <fieldset className={s.radios}>
            <legend>{t("localHome.largeCard")}</legend>
            <p className="mb-2 text-sm text-muted-foreground">{t("localHome.largeCardHint")}</p>
            {draft.genres.map(id => <label key={id} className={s.option}>
              <span>{t(filterOptionLabel(id))}</span><input type="radio" name="largeGenreId" value={id} checked={id === large} disabled={saving}
                onChange={() => {
                  if (inFlight.current || !initial) return;
                  setDraft(value => chooseHomeLargeGenre(value, initial, id));
                  setError(null);
                }} />
            </label>)}
          </fieldset>}
        </div>
        <footer className={sheet.footer}>{error && <p role="alert">{t("localHome." + error)}</p>}
          <ActionButton type="button" tone={update ? "primary" : "secondary"} className={sheet.apply + " " + s.save}
            busy={saving} disabled={!update} onClick={save}>{t("common.save")}</ActionButton>
        </footer>
      </DrawerContent>
    </Drawer>
  </section>;
}
