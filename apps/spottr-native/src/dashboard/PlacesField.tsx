import React, { useEffect, useState } from "react";
import { Keyboard, Pressable, View } from "react-native";
import { MapPin } from "lucide-react-native";
import { locationLabel, locationPlaceholder, VenuePicker, type LocationValue } from "@packages/app-core/venues/picker";
import { studioVenueOptions, type LocationPatch, type Venue } from "@packages/app-core/venues/domain";
import { useAuth } from "../auth/AuthProvider";
import { e } from "../studio/editorStyles";
import { flowColors as c } from "../studio/flowTheme";
import { AppModal } from "../ui/AppModal";
import { Text } from "../ui/Text";
import { usePreferences } from "../usePreferences";
import { LocationControls } from "../venues/ClubsScreen";
import { directory, places } from "../venues/location";

type Props = {
  value: LocationValue;
  venues: Venue[];
  error?: string;
  onSelect(patch: LocationPatch): void;
};

export function PlacesField({ value, venues, error, onSelect }: Props) {
  const { language } = usePreferences("copy");
  const ro = language === "ro";
  const { user } = useAuth("account");
  const [open, show] = useState(false);
  const close = () => { Keyboard.dismiss(); show(false); };
  const address = [value.city, value.locationAddress].filter(Boolean).join(" · ");
  const { changed } = studioVenueOptions(venues, value.locationSelection);
  return <View style={{ gap: 7 }} testID="studio-venue">
    <Pressable testID="event-venue-trigger" accessibilityRole="button"
      accessibilityState={{ expanded: open }} onPress={() => show(true)}
      style={[e.control, e.line, { gap: 10, paddingHorizontal: 14, paddingVertical: 11, minHeight: 54 }]}>
      <MapPin size={19} color={c.muted} />
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={e.strong}>{value.locationName || locationPlaceholder(ro)}</Text>
        {!!value.locationName && !!address && <Text style={e.label}>{address}</Text>}
      </View>
      {!!value.locationName && <Text style={e.link}>{ro ? "Schimbă" : "Change"}</Text>}
    </Pressable>
    {changed && <Text style={e.error}>{ro ? "Clubul și-a schimbat adresa. Alege-l din nou pentru a verifica locația."
      : "The club address changed. Select it again to review the location."}</Text>}
    {!!error && <Text style={e.error}>{error}</Text>}
    {open && <VenueSearch key={user?.id + ":" + language} ro={ro} value={value} venues={venues} onClose={close}
      onSelect={venue => { onSelect(venue); close(); }} />}
  </View>;
}

// Keep state above AppModal because it swaps sheet and dialog on rotation.
function VenueSearch({ ro, value, venues, onSelect, onClose }: Props & { ro: boolean; onClose(): void }) {
  const [, render] = useState(0);
  const [picker] = useState(() => new VenuePicker(
    directory, () => render(n => n + 1), (f, ms) => setTimeout(f, ms),
    { ro, current: value, owned: venues, places },
  ));
  useEffect(() => {
    picker.start();
    return () => picker.dispose();
  }, [picker]);
  return <AppModal presentation="sheet" title={locationLabel(ro)} open onClose={onClose}>
    <LocationControls items={picker.controls(ro, onSelect)} />
  </AppModal>;
}
