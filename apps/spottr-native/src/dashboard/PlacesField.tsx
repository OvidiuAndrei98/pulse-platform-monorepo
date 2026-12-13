import React, { useEffect, useRef, useState } from "react";
import { Keyboard, Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import { MapPin } from "lucide-react-native";
import { getRandomValues } from "expo-crypto";
import {
  createPlaceSearch, initialPlaceState, placeSession, venueAddress, venueMessage, type Venue,
} from "@packages/app-core/events/places";
import { accountApi, useAuth } from "../auth/AuthProvider";
import { StudioSearch } from "../studio/StudioFilters";
import { StudioPickerTrigger } from "../studio/StudioPicker";
import { e } from "../studio/editorStyles";
import { flowColors as c } from "../studio/flowTheme";
import { AppModal } from "../ui/AppModal";
import { Text } from "../ui/Text";
import { usePreferences } from "../usePreferences";
import { createPlacesApi } from "./places";

type Props = { value: string; error?: string; onSelect(venue: Venue): void };

export function PlacesField({ value, error, onSelect }: Props) {
  const { copy, language } = usePreferences("copy");
  const { user } = useAuth("account");
  const [open, show] = useState(false);
  const title = copy("eventForm.venue");
  const close = () => { Keyboard.dismiss(); show(false); };
  return <>
    <StudioPickerTrigger testID="event-venue-trigger" label={title} value={value}
      placeholder={copy("studioFlow.editor.chooseVenue")} open={open} onPress={() => show(true)} error={error} />
    {open && <VenueSearch key={user?.id + ":" + language} onClose={close}
      onSelect={venue => { onSelect(venue); close(); }} />}
  </>;
}

// Keep the session above AppModal, which swaps between sheet and dialog on rotation.
function VenueSearch({ onSelect, onClose }: Pick<Props, "onSelect"> & { onClose(): void }) {
  const { copy, language } = usePreferences("copy");
  const { width } = useWindowDimensions();
  const [state, setState] = useState(initialPlaceState);
  const search = useRef<ReturnType<typeof createPlaceSearch> | null>(null);
  const selected = useRef(onSelect);
  useEffect(() => { selected.current = onSelect; }, [onSelect]);
  useEffect(() => {
    const session = createPlaceSearch({
      api: createPlacesApi(accountApi), nonce: () => placeSession(getRandomValues(new Uint8Array(16))), language,
      onState: setState, onSelect: place => selected.current(place),
    });
    search.current = session;
    return () => { session.dispose(); search.current = null; };
  }, [language]);

  const message = venueMessage(state);
  return <AppModal presentation="sheet" title={copy("eventForm.venue")} open onClose={onClose}>
    <View style={s.body}>
    <StudioSearch testID="event-venue-input" autoFocus inSheet={width < 700}
      placeholder={copy("common.locationSearchPlaceholder")} query={state.query}
      onQueryChange={value => search.current?.change(value)} />
    {message && <Text testID={message.endsWith(".venueEmpty") ? "event-venue-empty" : undefined}
      accessibilityLiveRegion="polite" style={[e.label, s.message, state.error && e.error]}>{copy(message)}</Text>}
    {state.error && <Pressable testID="event-venue-retry" accessibilityRole="button"
      onPress={() => search.current?.retry()} style={s.retry}><Text style={e.link}>{copy("common.retry")}</Text></Pressable>}
    {!!state.predictions.length && <View testID="event-venue-results">
      {state.predictions.map(item => {
        const address = venueAddress(item);
        return <Pressable key={item.placeId} testID={"event-venue-" + item.placeId} accessibilityRole="button"
          disabled={state.selecting} onPress={() => void search.current?.select(item)}
          style={({ pressed }) => [s.result, pressed && { opacity: .7 }]}>
          <MapPin size={18} color={c.muted} />
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={e.strong}>{item.name}</Text>
            {!!address && <Text style={e.label}>{address}</Text>}
          </View>
        </Pressable>;
      })}
      <Text style={[e.label, s.attribution]}>Google Maps</Text>
    </View>}
    </View>
  </AppModal>;
}

const s = StyleSheet.create({
  body: { gap: 8, minHeight: 208 },
  message: { paddingHorizontal: 4, paddingTop: 10, fontSize: 14, lineHeight: 20 },
  retry: { minHeight: 44, justifyContent: "center", paddingHorizontal: 4 },
  result: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 13, paddingHorizontal: 4,
    minHeight: 54, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.line },
  attribution: { alignSelf: "flex-end", marginTop: 12 },
});
