"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AudioLines, Camera, Check, ChevronRight, Clock3, MicVocal, PenLine, Plus, Search, Star, Trash2, X } from "lucide-react";
import { orderedPerformers } from "@packages/app-core/events/dateTimeValues";
import { PublicEventsService, type SpotifyArtist } from "@/core/DataProvider";
import { ModalFrame, ModalHeader } from "@/components/ui/ModalFrame";
import { Input } from "@/components/ui/Field";
import { TimePicker } from "@/features/events/form/DateTimePicker";
import type { Draft } from "./editorData";
import { useStudioDesktop } from "./useStudioDesktop";
import settings from "@/components/profile/ProfileSettings.module.css";
import s from "./lineup.module.css";
import choice from "./choice.module.css";

type Artist = Draft["lineup"][number];
const blank = (): Artist => ({
  name:"", stage:"", imageUrl:"", spotifyUrl:"", performanceTime:"", source:"MANUAL", isHeadliner:false,
});

function Photo({ artist }: { artist: { imageUrl?:string|null } }) {
  const [failed, fail] = useState("");
  return artist.imageUrl && failed !== artist.imageUrl ?
    <img alt="" src={artist.imageUrl} onError={() => fail(artist.imageUrl ?? "")} /> : <MicVocal size={21}/>;
}

export function StudioLineup({ lineup, start, change }: {
  lineup: Artist[]; start: string; change(next: Artist[]): void;
}) {
  const { t } = useTranslation();
  const phone=!useStudioDesktop();
  const [current, select] = useState<number>();
  function save(artist?: Artist) {
    const next = [...lineup];
    if (current !== undefined && current >= 0) next.splice(current, 1, ...(artist ? [artist] : []));
    else if (artist) next.push(artist);
    change(orderedPerformers(next, start));
    select(undefined);
  }
  const rows = (phone ? orderedPerformers(lineup, start) : lineup).map((artist,index) => <button key={artist.id ?? index}
      className={s.row} type="button" onClick={()=>select(lineup.indexOf(artist))} data-testid="studio-artist">
      <span className={s.photo}><Photo artist={artist}/></span>
      <span><strong>{artist.name} {phone && artist.isHeadliner && <Star size={15} color="#ffca64"/>}</strong><small>{[artist.isHeadliner && t("lineup.headliner"),artist.stage,
        artist.source === "SPOTIFY" && t("lineup.spotify")].filter(Boolean).join(" · ")}</small></span>
      {artist.performanceTime && <time><Clock3 size={15}/>{artist.performanceTime}
        {start && artist.performanceTime < start.slice(11,16) && <sup>+1</sup>}</time>}
      <ChevronRight size={18}/>
    </button>);
  return <section className={s.lineup}>
    <p>{t("lineup.manageHint")}</p>
    {phone ? <div className={settings.surface+" "+s.program}>{rows}</div> : rows}
    <button className={s.add} type="button" onClick={()=>select(-1)} data-testid="studio-add-artist">
      <Plus size={19}/>{t("lineup.addArtist")}
    </button>
    {current !== undefined && <ArtistSheet value={lineup[current] ?? blank()} editing={current >= 0} save={save} close={()=>select(undefined)}/>}
  </section>;
}

function ArtistSheet({ value, editing, close, save }: {
  value:Artist; editing:boolean; close():void; save(artist?:Artist):void;
}) {
  const { t } = useTranslation();
  const { t: local } = useTranslation("studio");
  const [artist, set] = useState(value);
  const [manual, setManual] = useState(editing);
  const [removing, confirm] = useState(false);
  const [query, search] = useState("");
  const [results, found] = useState<SpotifyArtist[]>([]);
  const [looking, pending] = useState(false);
  const [uploading, busy] = useState(false);
  const [error, fail] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const searchField = useRef<HTMLInputElement>(null);
  const title = removing ? t("lineup.removeArtist",{name:artist.name}) : editing ? value.name : t("lineup.addArtist");
  const choosing = !manual && artist.source !== "SPOTIFY";
  const patch = (data:Partial<Artist>) => set(prev=>({...prev,...data}));
  useEffect(() => {
    const term = query.trim();
    if (!choosing || term.length < 2) { pending(false); found([]); return; }
    let active = true;
    found([]);
    pending(true);
    fail("");
    const timeout = setTimeout(() => {
      void PublicEventsService.searchSpotifyArtists(term)
        .then(rows => { if (active) found(rows); })
        .catch(() => { if (active) fail(t("feedback.actionFailed")); })
        .finally(() => { if (active) pending(false); });
    },300);
    return () => { active=false; clearTimeout(timeout); };
  },[query,choosing,t]);
  async function upload(image?: File) {
    if (!image || uploading) return;
    if (!["image/jpeg","image/png","image/webp"].includes(image.type)) return fail(t("media.invalidImage"));
    if (image.size > 5*1024*1024) return fail(t("media.imageTooLarge"));
    busy(true);
    fail("");
    try { patch({imageUrl:(await PublicEventsService.uploadArtistImage(image)).url}); }
    catch { fail(t("media.uploadFailed")); }
    finally { busy(false); }
  }
  function dismiss() {
    if (uploading) return;
    if (removing) confirm(false);
    else close();
  }
  return <ModalFrame open sheet label={title} className={choice.sheet + " " + s.artistSheet} onClose={dismiss} dismissible={!uploading} testId="studio-artist-sheet">
    <ModalHeader title={title} onClose={dismiss} disabled={uploading} />
    <div className={s.editor} data-drawer-keyboard-scroll>
      {removing ? <button className={s.remove} type="button" data-testid="studio-artist-confirm" onClick={()=>save()}>{t("lineup.removeArtist",{name:artist.name})}</button> :
        <fieldset disabled={uploading}>
          {!editing && <div className={s.tabs} role="group" aria-label={t("lineup.entryMethod")}>
            {[false,true].map(mode => <button type="button" key={String(mode)} aria-pressed={mode===manual}
              data-testid={mode ? "studio-manual-artist" : "studio-spotify-artist"}
              onClick={()=>{ if (mode!==manual || !mode && !choosing) {setManual(mode);search("");fail("");set(blank());} }}>
              {mode ? <PenLine size={16} aria-hidden/> : <AudioLines size={17} aria-hidden/>}
              {t(mode ? "lineup.manualEntry" : "lineup.spotify")}
            </button>)}
          </div>}
          {choosing ? <>
            <div className={s.search + " ui-input-shell ui-input-shell--brand"}>
              <Search size={19} aria-hidden/>
              <Input bare ref={searchField} type="search" value={query} autoComplete="off" placeholder={t("lineup.searchArtist")}
                aria-label={t("lineup.searchArtist")} onChange={event=>{search(event.target.value);fail("");}} enterKeyHint="search"
                onKeyDown={event=>{if(event.key==="Enter" && !event.nativeEvent.isComposing){event.preventDefault();event.currentTarget.blur();}}}/>
              {query && <button className={s.clear} type="button" aria-label={t("search.clearInput")} data-testid="studio-artist-clear"
                onClick={()=>{search("");fail("");searchField.current?.focus();}}><X size={16} aria-hidden/></button>}
            </div>
            {looking ? <p role="status">{t("lineup.searching")}</p> : query.trim().length >= 2 && !results.length && !error &&
              <p role="status">{local("noResults")}</p>}
            {!!results.length && <div className={s.results}>{results.map(item=><button key={item.id} className={s.row} type="button" data-testid="studio-artist-result"
              onClick={()=>set({...blank(),source:"SPOTIFY",name:item.name,imageUrl:item.imageUrl||"",spotifyUrl:item.spotifyUrl||""})}>
              <span className={s.photo}><Photo artist={item}/></span>
              <span><strong>{item.name}</strong><small>{item.genres?.slice(0,2).join(" · ") || t("lineup.spotifyArtist")}</small></span><Plus size={18}/>
            </button>)}</div>}
          </> : <>
            <div className={s.identity}>
              <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" hidden
                onChange={e=>{void upload(e.target.files?.[0]);e.target.value="";}}/>
              <button type="button" className={s.photo} onClick={()=>file.current?.click()} aria-label={t(artist.imageUrl ? "media.replaceImage" : "lineup.uploadImage")}>
                <Photo artist={artist}/><Camera size={19}/>
              </button>
              <label>{t("lineup.artistName")}<Input type="text" maxLength={120} value={artist.name} placeholder={t("lineup.artistNamePlaceholder")}
                onChange={event=>patch({name:event.target.value})} data-testid="studio-artist-name"/></label>
            </div>
            <div className={s.fields}>
              <label>{t("lineup.stage")}<Input type="text" value={artist.stage} maxLength={120} placeholder={t("lineup.stagePlaceholder")}
                onChange={event=>patch({stage:event.target.value})}/></label>
              <div>{t("lineup.time")}<TimePicker sheetClassName={choice.sheet} value={artist.performanceTime} onChange={performanceTime=>patch({performanceTime})}/></div>
            </div>
            <button type="button" role="switch" aria-checked={artist.isHeadliner} onClick={()=>patch({isHeadliner:!artist.isHeadliner})}
              className={s.row}><Star size={19}/><span>{t("lineup.headliner")}<small>{t("lineup.headlinerHint")}</small></span><i/></button>
            <details><summary>{t("lineup.optionalLinks")}</summary>
              <label>{t("lineup.imageUrl")}<Input type="url" value={artist.imageUrl} onChange={event=>patch({imageUrl:event.target.value})}/></label>
              {artist.source === "MANUAL" && <label>{t("lineup.spotifyProfile")}<Input type="url" value={artist.spotifyUrl} onChange={event=>patch({spotifyUrl:event.target.value})}/></label>}
            </details>
            {editing && <button className={s.remove} type="button" data-testid="studio-artist-remove" onClick={()=>confirm(true)}><Trash2 size={18}/>{t("lineup.removeArtist",{name:value.name})}</button>}
            <button className={s.save} type="button" data-testid="studio-artist-save" disabled={!artist.name.trim() || uploading}
              onClick={()=>save({...artist,name:artist.name.trim()})}><Check size={18}/>{t(editing ? "datePicker.done" : "lineup.addToLineup")}</button>
          </>}
          {uploading && <p role="status">{t("lineup.uploading")}</p>}
          {error && <p role="alert">{error}</p>}
        </fieldset>}
    </div>
  </ModalFrame>;
}
