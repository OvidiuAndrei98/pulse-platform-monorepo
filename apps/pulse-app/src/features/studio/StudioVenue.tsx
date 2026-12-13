"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, MapPin, Search } from "lucide-react";
import { ApiClient } from "@packages/api-client/client";
import {
  createPlaceSearch, createVenueApi, initialPlaceState, placeSession, venueAddress, venueMessage, type Venue,
} from "@packages/app-core/events/places";
import { ModalFrame, ModalHeader } from "@/components/ui/ModalFrame";
import { Input } from "@/components/ui/Field";
import { useStudio } from "./StudioWorkspace";
import s from "./choice.module.css";

const api = createVenueApi({
  autocomplete: (query, signal) => ApiClient.instance.get("/dashboard/places/autocomplete", {
    params: { query }, signal, cache: "no-store",
  }),
  details: (query, signal) => ApiClient.instance.get("/dashboard/places/details", {
    params: { query }, signal, cache: "no-store",
  }),
});

type Props = { value: string; invalid: boolean; onSelect(venue: Venue): void };

export function StudioVenue({ value, invalid, onSelect }: Props) {
  const { t, i18n } = useTranslation();
  const { user } = useStudio();
  const [open, show] = useState(false);
  const title = t("eventForm.venue");
  const close = () => show(false);
  return <>
    <button type="button" className={s.trigger} aria-haspopup="dialog" aria-expanded={open} aria-invalid={invalid}
      aria-label={value ? title + ", " + value : title} data-testid="event-venue-trigger" onClick={() => show(true)}>
      <span>{value || t("studioFlow.editor.chooseVenue")}</span><ChevronDown size={18} />
    </button>
    {open && <ModalFrame open onClose={close} label={title} sheet testId="studio-venue" className={s.sheet}>
      <ModalHeader title={title} onClose={close} />
      <VenueSearch key={user.properties.id + ":" + i18n.language} onSelect={venue => { onSelect(venue); close(); }} />
    </ModalFrame>}
  </>;
}

function VenueSearch({ onSelect }: Pick<Props, "onSelect">) {
  const { t, i18n } = useTranslation();
  const [state, setState] = useState(initialPlaceState);
  const search = useRef<ReturnType<typeof createPlaceSearch> | null>(null);
  const selected = useRef(onSelect);
  useEffect(() => { selected.current = onSelect; }, [onSelect]);
  useEffect(() => {
    const session = createPlaceSearch({
      api, nonce: placeSession, language: i18n.language, onState: setState, onSelect: place => selected.current(place),
    });
    search.current = session;
    return () => { session.dispose(); search.current = null; };
  }, [i18n.language]);

  const message = venueMessage(state);
  return <div className={s.body + " " + s.venues} data-drawer-keyboard-scroll>
    <div className={s.search + " ui-input-shell"}><Search aria-hidden size={19} />
      <Input bare type="search" autoComplete="off" data-dialog-initial-focus data-testid="event-venue-input"
        placeholder={t("common.locationSearchPlaceholder")} aria-label={t("eventForm.venue")} value={state.query}
        enterKeyHint="search" onChange={event => search.current?.change(event.currentTarget.value)}
        onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); } }} />
    </div>
    {message && <p role={state.error ? "alert" : "status"} data-testid={message.endsWith(".venueEmpty") ? "event-venue-empty" : undefined}>
      {t(message)}
    </p>}
    {state.error && <button type="button" className={s.retry} data-testid="event-venue-retry"
      onClick={() => search.current?.retry()}>{t("common.retry")}</button>}
    {!!state.predictions.length && <div data-testid="event-venue-results">
      {state.predictions.map(item => {
        const address = venueAddress(item);
        return <button type="button" key={item.placeId} data-testid={"event-venue-" + item.placeId}
          disabled={state.selecting} onClick={() => void search.current?.select(item)}>
          <MapPin aria-hidden size={18} /><span>{item.name}{address && <small>{address}</small>}</span>
        </button>;
      })}
      <small className={s.attribution}>Google Maps</small>
    </div>}
  </div>;
}
