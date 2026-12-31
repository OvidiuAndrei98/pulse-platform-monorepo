"use client";

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { MapPin } from "lucide-react";
import { locationLabel, locationPlaceholder, VenuePicker, type LocationValue } from "@packages/app-core/venues/picker";
import { studioVenueOptions, type LocationPatch, type Venue } from "@packages/app-core/venues/domain";
import { LocationControls } from "@/app/clubs/Controls";
import { directory, places } from "@/app/clubs/location";
import { ModalFrame, ModalHeader } from "@/components/ui/ModalFrame";
import { useStudio } from "./StudioWorkspace";
import s from "./choice.module.css";

type Props = {
  value: LocationValue;
  venues: Venue[];
  invalid: boolean;
  onSelect(patch: LocationPatch): void;
};

export function StudioVenue({ value, venues, invalid, onSelect }: Props) {
  const { i18n } = useTranslation();
  const ro = i18n.language.startsWith("ro");
  const { user } = useStudio();
  const [open, show] = useState(false);
  const title = locationLabel(ro);
  const close = () => show(false);
  const address = [value.city, value.locationAddress].filter(Boolean).join(" · ");
  const { changed } = studioVenueOptions(venues, value.locationSelection);
  return <div data-testid="studio-venue">
    <button type="button" className={s.trigger + " " + s.venueTrigger}
      aria-haspopup="dialog" aria-expanded={open} aria-invalid={invalid}
      data-testid="event-venue-trigger" onClick={() => show(true)}>
      <MapPin size={19} aria-hidden />
      <span>{value.locationName || locationPlaceholder(ro)}
        {value.locationName && address && <small>{address}</small>}
      </span>
      {value.locationName && <b>{ro ? "Schimbă" : "Change"}</b>}
    </button>
    {changed && <small role="alert">{ro ? "Clubul și-a schimbat adresa. Alege-l din nou pentru a verifica locația."
      : "The club address changed. Select it again to review the location."}</small>}
    {open && <ModalFrame open onClose={close} label={title} sheet testId="studio-venue-modal" className={s.sheet}>
      <ModalHeader title={title} onClose={close} />
      <VenueSearch key={user.properties.id + ":" + i18n.language} ro={ro} value={value} venues={venues}
        onSelect={venue => { onSelect(venue); close(); }} />
    </ModalFrame>}
  </div>;
}

function VenueSearch({ ro, value, venues, onSelect }: Omit<Props, "invalid"> & { ro: boolean }) {
  const [, render] = useState(0);
  const [picker] = useState(() => new VenuePicker(
    directory, () => render(n => n + 1), (f, ms) => setTimeout(f, ms),
    { ro, current: value, owned: venues, places },
  ));
  useEffect(() => {
    picker.start();
    return () => picker.dispose();
  }, [picker]);
  return <div className={s.locationBody} data-drawer-keyboard-scroll key={picker.onMap ? "pin" : "search"}>
    <LocationControls items={picker.controls(ro, onSelect)} />
  </div>;
}
