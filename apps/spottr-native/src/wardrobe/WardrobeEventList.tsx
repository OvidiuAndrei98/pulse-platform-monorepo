import { Shirt } from "lucide-react-native";
import { filterWardrobeEvents, wardrobeDeskText, wardrobeEventPhase } from "@packages/app-core/wardrobe/flow";
import { wardrobeText, type WardrobeEvent } from "@packages/app-core/wardrobe/model";
import { scannerLabels } from "@packages/app-core/tickets/scanner";
import { OperationEventPicker } from "../dashboard/OperationEventPicker";
import { formatDate } from "../data/events";
import { usePreferences } from "../usePreferences";

function stock(event: WardrobeEvent, ro: boolean, past = false) {
  const { storedItems: items, occupiedCount: places } = event;
  if (items == null) return "";
  if (past) return items ? ro ? items === 1 ? "1 obiect neridicat" : items + " obiecte neridicate"
    : items + (items === 1 ? " unclaimed item" : " unclaimed items") : "";
  if (places == null) return "";
  const count = ro ? items === 1 ? "1 obiect" : items + " obiecte" : items + (items === 1 ? " item" : " items");
  const occupied = ro ? places === 1 ? "1 loc ocupat" : places + " locuri ocupate"
    : places + (places === 1 ? " spot occupied" : " spots occupied");
  return count + " · " + occupied;
}

export function WardrobeEventList({events, search, onSearch, onSelect, onRefresh, loading, busy, error}: {
  events: readonly WardrobeEvent[];
  search: string;
  onSearch: (text: string) => void;
  onSelect: (id: string) => void;
  onRefresh: () => void;
  loading: boolean;
  busy: boolean;
  error: boolean;
}) {
  const {language, copy} = usePreferences();
  const ro = language === "ro";
  const labels = scannerLabels(ro);
  const now = Date.now();
  const start = (e: WardrobeEvent) => Date.parse(e.startTime ?? "") || Number.MAX_SAFE_INTEGER;
  const active = filterWardrobeEvents(events, "active", search, now).sort((a,b) => start(a)-start(b));
  const history = filterWardrobeEvents(events, "past", search, now)
    .sort((a,b) => Number(!!b.storedItems)-Number(!!a.storedItems) || start(b)-start(a));
  const phase = (event: WardrobeEvent) => wardrobeEventPhase(event,now);
  const [hero,...live] = active.filter(event => phase(event) === "live");
  const configure = ro ? "Configurează garderoba" : "Set up cloakroom";
  const setup = ro ? "Garderobă neconfigurată" : "Not set up";
  const group = (title: string, rows: WardrobeEvent[], past = false) => ({
    title,
    rows: rows.map(event => {
      const note = past ? stock(event,ro,true) : event.configured === false
        ? event.canManage ? ro ? "Configurează" : "Set up" : setup
        : phase(event) === "live" ? stock(event,ro) : "";
      const date = event.startTime ? formatDate(event.startTime,language,!past && !note) : "";
      return {...event, detail:[date, note || event.location].filter(Boolean).join(" · "), onPress:()=>onSelect(event.id)};
    }),
  });
  return <OperationEventPicker prefix="wardrobe-event-" icon={Shirt}
    value={search} onSearch={onSearch} onRefresh={onRefresh} disabled={busy}
    loading={loading} empty={error ? "" : search ? copy("wardrobeSetup.noMatches") : wardrobeText(ro).noEvents}
    hero={hero && {
      ...hero, startTime:hero.startTime!,detail:hero.location ?? "",
      indicator:hero.configured === false ? setup : stock(hero,ro),
      action:hero.configured === false && hero.canManage ? configure : wardrobeDeskText(ro).open,
      actionIcon:Shirt, onPress:()=>onSelect(hero.id),
    }}
    sections={[
      group(labels.live,live),
      group(ro?"În pregătire":"Upcoming", active.filter(event => phase(event) === "upcoming")),
      group(ro?"Alte evenimente":"Other events", active.filter(event => ["active","other"].includes(phase(event)))),
      group(labels.previous,history,true),
    ]}
  />;
}
