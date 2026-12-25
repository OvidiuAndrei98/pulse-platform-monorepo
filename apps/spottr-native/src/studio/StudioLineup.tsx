import React, { useEffect, useState } from "react";
import { Keyboard, Pressable, StyleSheet, Switch, View, type ViewInstance } from "react-native";
import { Camera, Check, ChevronDown, ChevronRight, Clock3, Mic2, Pencil, Plus, Star, Trash2, X } from "lucide-react-native";
import { useQuery } from "@tanstack/react-query";
import { accountApi } from "../auth/AuthProvider";
import { EditorTimeField } from "../dashboard/DateTimeField";
import { useAction } from "../dashboard/common";
import type { EventDraft } from "../dashboard/data";
import type { EditorErrors } from "../dashboard/editorModel";
import { uploadDashboardImage } from "../dashboard/media";
import { AppModal } from "../ui/AppModal";
import { FormInput } from "../ui/FormInput";
import { EventImage, Feedback, Loading } from "../ui/common";
import { Text } from "../ui/Text";
import { usePreferences } from "../usePreferences";
import { EditorAction, EditorCard, e, summary } from "./StudioEditorControls";
import { phonePanel } from "./AccountSections";
import { StudioSearch } from "./StudioFilters";
import { orderedPerformers } from "./editorDraft";
import { flowColors as c, useFlowLayout } from "./flowTheme";

type Artist = NonNullable<EventDraft["lineup"]>[number];
type Result = Pick<Artist, "name" | "imageUrl" | "spotifyUrl"> & { id: string };
type Props = {
  value: Artist[];
  starts: string;
  onChange(artists: Artist[]): void;
  disabled: boolean;
  errors: EditorErrors;
  target?: { index: number; ref: React.Ref<ViewInstance> };
  onBusy(busy: boolean): void;
};

function Portrait({ artist }: { artist: Artist | Result }) {
  return artist.imageUrl ? <EventImage uri={artist.imageUrl} style={s.portrait} /> :
    <View style={[s.portrait, s.placeholder]}><Mic2 size={20} color={c.muted} /></View>;
}

function ArtistLookup({ choose, disabled }: { disabled: boolean; choose(artist: Artist): void }) {
  const { copy } = usePreferences("copy");
  const [text, search] = useState("");
  const [query, update] = useState("");
  const current = text.trim();
  useEffect(() => {
    const timer = setTimeout(() => update(current), 300);
    return () => clearTimeout(timer);
  }, [current]);
  const ready = query === current && query.length >= 2;
  const results = useQuery({
    queryKey: ["dashboard-spotify", query],
    enabled: ready,
    queryFn: ({ signal }) => accountApi<Result[]>("/spotify/search?q=" + encodeURIComponent(query), { signal }),
  });
  return <View style={{ gap: 12 }}>
    <StudioSearch testID="editor-artist-search" query={text} onQueryChange={value => search(value.slice(0, 120))}
      placeholder={copy("lineup.searchArtist")} />
    {ready && (results.isPending ? <Loading /> : results.isError ?
      <Feedback title={copy("feedback.loadFailed")} retry={() => void results.refetch()} /> :
      results.data?.length ? results.data.map(artist => (
        <Pressable key={artist.id} testID={"flow-spotify-" + artist.id} accessibilityRole="button"
          disabled={disabled} style={[e.line, s.row]} onPress={() => {
            Keyboard.dismiss();
            choose({ source: "SPOTIFY", name: artist.name, imageUrl: artist.imageUrl,
              spotifyUrl: artist.spotifyUrl, isHeadliner: false });
          }}>
          <Portrait artist={artist} />
          <View style={s.identity}>
            <Text style={e.strong}>{artist.name}</Text>
            <Text style={e.label}>{copy("lineup.spotifyArtist")}</Text>
          </View>
          <Plus color={c.ink} size={19} />
        </Pressable>
      )) : <Text style={e.label}>{copy("common.noOptions")}</Text>)}
    <EditorCard id="editor-artist-mode-manual" icon={Pencil} label={copy("lineup.manualEntry")}
      onPress={disabled ? undefined : () => { Keyboard.dismiss(); choose({ name: "", source: "MANUAL", isHeadliner: false }); }} />
  </View>;
}

function ArtistSheet({ initial, remove, close, save, onBusy }: {
  initial: Artist; remove?: () => void; close(): void; save(value: Artist): void; onBusy(busy: boolean): void;
}) {
  const { copy } = usePreferences("copy");
  const { width } = useFlowLayout();
  const [draft, set] = useState(initial);
  const [links, expand] = useState(false);
  const [confirming, confirm] = useState(false);
  const existing = !!remove;
  const removeTitle = copy("lineup.removeArtist", { name: initial.name });
  const upload = useAction();
  const patch = (change: Partial<Artist>) => set(prev => ({ ...prev, ...change }));
  const photo = async () => {
    if (upload.busy) return;
    onBusy(true);
    try {
      await upload.run(() => uploadDashboardImage("artist-image"), undefined, url => {
        if (url) patch({ imageUrl: url });
      });
    } finally { onBusy(false); }
  };
  const field = (key: "name" | "stage" | "spotifyUrl" | "imageUrl", label: string, placeholder?: string) => {
    const link = key.endsWith("Url");
    return <View style={{ gap: 7 }}>
      <Text style={e.label}>{label}</Text>
      <FormInput variant="bare" inSheet={width < 700} value={draft[key] ?? ""} editable={!upload.busy}
        accessibilityLabel={label} testID={"editor-artist-" + key} onChangeText={value => patch({ [key]: value })}
        maxLength={link ? 2048 : 120} keyboardType={link ? "url" : "default"} autoCorrect={false}
        autoCapitalize={link ? "none" : "words"} placeholder={placeholder} style={[e.control, e.text]} />
    </View>;
  };
  if (confirming && remove) return <AppModal presentation="sheet" open title={removeTitle} onClose={close}>
    <View style={{ gap: 12 }}>
      <EditorAction id="editor-artist-remove-confirm" label={copy("common.confirm")} icon={Trash2} onPress={remove} />
      <EditorAction id="editor-artist-remove-cancel" label={copy("common.cancel")} icon={X} secondary onPress={() => confirm(false)} />
    </View>
  </AppModal>;
  return <AppModal presentation="sheet" title={existing ? initial.name : copy("lineup.addArtist")}
    open dismissible={!upload.busy} onClose={close}
    footer={<View style={{ width: "100%" }}><EditorAction id="editor-artist-add" label={copy(existing ? "common.save" : "lineup.addToLineup")}
      disabled={upload.busy || !draft.name.trim()} icon={existing ? Check : Plus}
      onPress={() => { Keyboard.dismiss(); save({ ...draft, name: draft.name.trim(), stage: draft.stage?.trim() }); }} /></View>}>
    <View style={{ gap: 16 }}>
      <Pressable testID="editor-artist-photo" accessibilityRole="button" disabled={upload.busy}
        onPress={photo} style={[e.line, { gap: 14 }]}>
        <Portrait artist={draft} />
        <View style={s.identity}>
          <Text style={e.strong}>{draft.source === "SPOTIFY" ? draft.name : copy("lineup.photo")}</Text>
          <Text style={e.label}>{copy(upload.busy ? "lineup.uploading" : draft.imageUrl ? "media.replaceImage" : "lineup.uploadImage")}</Text>
        </View>
        <Camera size={19} color={c.muted} />
      </Pressable>
      {upload.feedback}
      {draft.source !== "SPOTIFY" && field("name", copy("lineup.artistName"), copy("lineup.artistNamePlaceholder"))}
      {field("stage", copy("lineup.stage"), copy("lineup.stagePlaceholder"))}
      <View style={[e.line, { justifyContent: "space-between", gap: 12 }]}>
        <View style={{ flex: 1, gap: 7 }}>
          <Text style={e.label}>{copy("lineup.time")}</Text>
          <EditorTimeField value={draft.performanceTime ?? ""} disabled={upload.busy}
            onChange={performanceTime => patch({ performanceTime })} triggerStyle={e.control}
            accessibilityLabel={copy("lineup.time")}
            triggerContent={<><Clock3 size={18} color={c.muted} />
              <Text style={e.text}>{draft.performanceTime || "– – : – –"}</Text></>} />
        </View>
        <View style={{ alignItems: "flex-end", gap: 7 }}>
          <Text style={e.label}>{copy("lineup.headliner")}</Text>
          <View style={{ minHeight: 53, justifyContent: "center" }}>
            <Switch value={!!draft.isHeadliner} disabled={upload.busy} accessibilityLabel={copy("lineup.headliner")}
              trackColor={{ false: "#4A4A54", true: c.pink }} onValueChange={isHeadliner => patch({ isHeadliner })} />
          </View>
        </View>
      </View>
      <Pressable style={[e.line, { gap: 8, minHeight: 44 }]} onPress={() => expand(!links)}
        accessibilityRole="button" accessibilityState={{ expanded: links }}>
        <Text style={e.strong}>{copy("lineup.optionalLinks")}</Text>
        <ChevronDown size={16} color={c.muted} style={{ transform: [{ rotate: links ? "180deg" : "0deg" }] }} />
      </Pressable>
      {links && field("imageUrl", copy("lineup.imageUrl"))}
      {links && draft.source !== "SPOTIFY" && field("spotifyUrl", copy("lineup.spotifyProfile"))}
      {remove && <Pressable testID="editor-artist-remove" accessibilityRole="button" disabled={upload.busy}
        style={[e.line, { minHeight: 44, gap: 10 }]} onPress={() => { Keyboard.dismiss(); confirm(true); }}>
        <Trash2 size={18} color="#FF668E" />
        <Text style={e.error}>{removeTitle}</Text>
      </Pressable>}
    </View>
  </AppModal>;
}

export function StudioLineup({ value, onChange, starts, disabled, target, errors, onBusy }: Props) {
  const { copy } = usePreferences("copy");
  const {wide}=useFlowLayout();
  const [selected, select] = useState<{ artist: Artist; index?: number }>();
  return <View style={{ gap: 20 }}>
    {!!value.length && <View style={[e.box, !wide && phonePanel, { paddingHorizontal: 14 }]}>
      {(wide ? value : orderedPerformers([...value],starts)).map((artist,position) => {
        const index=value.indexOf(artist);
        const problem = errors["lineup." + index];
        return <View testID={"editor-artist-" + index} ref={target?.index === index ? target.ref : undefined}
          key={artist.id || index} style={[e.line, s.row, position > 0 && s.divider]}>
          <Pressable accessibilityRole="button" disabled={disabled} onPress={() => select({ artist, index })}
            style={[e.line, { flex: 1, gap: 12, minHeight: 54 }]}>
            <Portrait artist={artist} />
            <View style={s.identity}>
              <View style={[e.line, { gap: 5 }]}>
                <Text style={e.strong}>{artist.name}</Text>
                {artist.isHeadliner && <Star size={14} color={c.pink} fill={c.pink} accessibilityLabel={copy("lineup.headliner")} />}
              </View>
              {!!(artist.performanceTime || artist.stage) && <Text style={e.label}>{summary(artist.performanceTime, artist.stage)}</Text>}
              {!!problem && <Text style={e.error}>{copy(problem)}</Text>}
            </View>
            <ChevronRight size={16} color={c.muted} />
          </Pressable>
        </View>;
      })}
    </View>}
    <ArtistLookup disabled={disabled} key={value.length} choose={artist => select({ artist })} />
    {selected && <ArtistSheet initial={selected.artist} remove={selected.index === undefined ? undefined : () => {
        onChange(value.filter((_, n) => n !== selected.index));
        select(undefined);
      }}
      close={() => select(undefined)} onBusy={onBusy} save={artist => {
        const next = [...value];
        next[selected.index ?? value.length] = artist;
        onChange(orderedPerformers(next, starts));
        select(undefined);
      }} />}
  </View>;
}

const s = StyleSheet.create({
  row: { gap: 8, minHeight: 72, paddingVertical: 9 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line },
  identity: { flex: 1, minWidth: 0, gap: 4 },
  portrait: { width: 44, height: 44, borderRadius: 22 },
  placeholder: { backgroundColor: c.panel, alignItems: "center", justifyContent: "center" },
});
