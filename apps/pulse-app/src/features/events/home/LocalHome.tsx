"use client";

import { readHomeValue, rememberHomeValue } from "./deviceStorage";
import { MapPin } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { buildLocalHome } from "@packages/app-core/events/localHome";
import { eventCities } from "@packages/app-core/events/constants";
import { PROMOTION_REFRESH_MS } from "@packages/app-core/events/promotions";
import { useEventDetails } from "@/components/EventDetailsSheet";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import { PublicEventsService, type Event, type PromotedEvent, type User } from "@/core/DataProvider";
import { useDataProvider } from "@/core/DataProviderContext";
import { ThemedSelect } from "@/features/events/form/ThemedSelect";
import { WardrobeCard } from "@/features/wardrobe/Wardrobe";
import { useCachedClientQuery } from "@/lib/useCachedClientQuery";
import { HomeHeader } from "./HomeHeader";
import { HomeMusic, useHomeMusic } from "./HomeMusic";
import { HomePreview, type HomeEntry } from "./HomePreview";
import { HeroCarouselContent } from "./PromotedEventsHeroCarousel";
import { chooseHomeCity, useHomeLocation } from "./useHomeLocation";

const impressed = new Set<string>();
export function LocalHome() {
  const { user, loading } = useDataProvider();
  const location = useHomeLocation();
  return <HomeContent key={user?.properties.id || (loading ? "loading" : "guest")} user={user} loading={loading} location={location}/>;
}
function HomeContent({ user, loading, location }: { user?: User; loading: boolean; location: ReturnType<typeof useHomeLocation> }) {
  const { t } = useTranslation();
  const { selectedEvent } = useEventDetails();
  const { city, coords } = location;
  const viewer = user?.properties.id || "guest";
  const scope = !loading && city ? viewer + ":" + city : null;
  const catalog = useCachedClientQuery<Event[] | undefined>(scope ? "events:home:" + scope : null, () => PublicEventsService.getHomeEvents(city!), undefined);
  const campaigns = useCachedClientQuery<PromotedEvent[] | undefined>(scope ? "home-promotions:" + scope : null, () => PublicEventsService.getPromotedEvents(city!), undefined);
  const music = useHomeMusic(user, loading);
  const [editor, setEditor] = useState(false);
  const editing = useRef(editor);
  editing.current = editor;
  const [changeSavedCity, setChangeSavedCity] = useState(false);
  const [now, setNow] = useState(Date.now);
  const [seed] = useState(() => Math.random().toString(36));
  const [returnToken, setReturnToken] = useState(0);
  const [foreground, setForeground] = useState(true);
  const [overlay, setOverlay] = useState(false);
  const [checking, setChecking] = useState(true);
  const sequence = useRef(0);
  const refreshing = useRef(true);
  const pendingReturn = useRef(false);
  const revalidate = useCallback(async (advance: boolean) => {
    pendingReturn.current ||= advance && !editing.current;
    const run = ++sequence.current;
    refreshing.current = true;
    setChecking(true);
    setNow(Date.now());
    await Promise.all([catalog.retry(), campaigns.retry(), music.retry()]);
    if (run !== sequence.current) return;
    refreshing.current = false;
    if (pendingReturn.current) { setReturnToken(v => v + 1); pendingReturn.current = false; }
    setChecking(false);
    setNow(Date.now());
  }, [catalog.retry, campaigns.retry, music.retry]);
  useEffect(() => {
    pendingReturn.current = false;
    void revalidate(false);
    const visibility = () => {
      setForeground(!document.hidden);
      if (!document.hidden) void revalidate(true);
    };
    setForeground(!document.hidden);
    document.addEventListener("visibilitychange", visibility);
    const timer = window.setInterval(() => { if (!document.hidden) void campaigns.retry(); }, PROMOTION_REFRESH_MS);
    return () => { sequence.current++; document.removeEventListener("visibilitychange", visibility); clearInterval(timer); };
  }, [revalidate, campaigns.retry]);
  const wasInDetail = useRef(false);
  useEffect(() => {
    if (!selectedEvent && wasInDetail.current && !document.hidden) void revalidate(true);
    wasInDetail.current = !!selectedEvent;
  }, [revalidate, selectedEvent]);
  useEffect(() => {
    const read = () => setOverlay(!!document.querySelector('[role="dialog"]:not([data-state="closed"])'));
    const observer = new MutationObserver(read);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["role","data-state"] });
    read();
    return () => observer.disconnect();
  }, []);
  const model = useMemo(() => buildLocalHome({
    events: catalog.data, campaigns: campaigns.data, city: city || "", coords, genres: music.genres,
    signedIn: !!user, now, seed,
  }), [catalog.data, campaigns.data, city, coords, music.genres, user, now, seed]);
  useEffect(() => {
    if (!model.nextChangeAt) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(1, Math.min(2_147_483_647, model.nextChangeAt - Date.now() + 1)));
    return () => clearTimeout(timer);
  }, [model.nextChangeAt]);
  const active = foreground && !checking && !overlay && !editor && !selectedEvent;
  const metric = useCallback((entry: HomeEntry, type: "click" | "impression") => {
    if (!entry.campaignId || !active || refreshing.current || document.hidden) return;
    const campaign = campaigns.data?.find(row => row.campaignId === entry.campaignId);
    if (!campaign || Date.parse(campaign.event.endTime) <= Date.now() || campaign.endsAt && Date.parse(campaign.endsAt) <= Date.now()) return;
    let key = readHomeValue("pulse:promotion-viewer");
    if (!key) {
      if (!globalThis.crypto?.randomUUID) return;
      key = crypto.randomUUID();
      rememberHomeValue("pulse:promotion-viewer", key);
    }
    const impression = key + ":" + entry.campaignId;
    if (type === "impression") {
      if (impressed.has(impression)) return;
      impressed.add(impression);
    }
    void PublicEventsService.trackPromotion(entry.campaignId, type, key).catch(() => { if (type === "impression") impressed.delete(impression); });
  }, [active, campaigns.data]);
  const error = catalog.error || campaigns.error || campaigns.refreshError || catalog.refreshError;
  const waiting = checking || loading || catalog.pending || campaigns.pending || model.heroState === "pending";
  const context = <>
    {city && <p className="flex flex-wrap items-center gap-x-2 gap-y-1">{location.status === "confirmed"
      ? <span className="inline-flex items-center gap-1 font-semibold"><MapPin size={14}/>{city}</span>
      : <button type="button" className="inline-flex min-h-9 items-center gap-1 font-semibold" aria-expanded={changeSavedCity} data-testid="home-saved-city"
          title={t("localHome.chooseCity")} onClick={() => setChangeSavedCity(value => !value)}><MapPin size={14}/>{t("localHome.savedCity", {city})}</button>}
      {catalog.data && !catalog.error && !catalog.refreshError && <span className="text-muted-foreground">{t("home.exploreTonight", {count: model.tonightCount})}</span>}</p>}
  </>;
  return <div className="min-h-screen text-foreground pb-[calc(var(--spottr-bottom-nav-height)+env(safe-area-inset-bottom)+3rem)]">
    <HomeHeader user={user} loading={loading} events={catalog.data} context={context}/>
    <div className="app-page-gutter mx-auto max-w-7xl"><WardrobeCard /></div>
    {(!city || changeSavedCity) && location.status !== "confirmed" && location.status !== "locating" && <div className="app-page-gutter mx-auto mt-5 max-w-7xl">
      <div className="max-w-sm space-y-2"><p className="text-sm text-muted-foreground">{t("localHome." + location.status)}</p>
        <ThemedSelect value="" testId="home-city" icon={MapPin} placeholder={t("localHome.chooseCity")} options={eventCities.map(city => ({value: city, label: city}))} onChange={city => { chooseHomeCity(city); setChangeSavedCity(false); }}/>
        <button type="button" className="min-h-11 text-sm text-primary" onClick={location.retry}>{t("common.retry")}</button>
      </div></div>}
    {!city && location.status === "locating" && <div className="app-page-gutter mx-auto mt-6 max-w-7xl"><RequestProgress label={t("common.loading")} /></div>}
    {city && <>
      {error ? <div className="app-page-gutter mx-auto mt-6 max-w-7xl"><RequestError onRetry={() => void revalidate(true)}/></div> :
        model.heroState === "empty" && !waiting ? <div className="app-page-gutter mx-auto mt-6 max-w-7xl"><div className="rounded-3xl bg-white/[.045] p-6"><p>{t("localHome.empty", { city })}</p>
          <Link className="mt-2 inline-flex min-h-11 items-center text-primary" href="/events">{t("localHome.explore")}</Link></div></div> :
          <div className="relative">{waiting && (!model.hero.length || model.hero[0]?.campaignId) && <div role="status" className="absolute inset-0 z-10 grid place-items-center bg-background text-sm text-muted-foreground">{t("common.loading")}</div>}
            <HeroCarouselContent key={scope} items={model.hero} interval={5000} context={scope || undefined} suspended={!active}
              canOpen={() => !refreshing.current} returnToken={returnToken} onMetric={metric}/>
          </div>}
    </>}
    <HomeMusic music={music} city={city} open={editor} onOpenChange={setEditor}/>
    {city && !error && !catalog.pending && !campaigns.pending && model.rails.map(rail => rail.items.length > 0 &&
      <HomePreview key={rail.kind} rail={rail} city={city} coords={coords} user={user} active={active} onMetric={metric}/>)}
  </div>;
}

