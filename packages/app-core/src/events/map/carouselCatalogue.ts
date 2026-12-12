type Row = { id: string };
type Catalogue<T extends Row> = { events: T[]; activeIndex: number };

// Keep the ordered card slots intact through an interaction. Metadata for IDs
// still present may update immediately. The parent owns action eligibility.
export function createCarouselCatalogue<T extends Row>() {
  let display: Catalogue<T> | undefined;
  let source: T[] | undefined, revision: number | undefined, filter: string | undefined;
  let waiting = false;
  return {
    get pending() { return waiting; },
    read(events: T[], activeIndex: number, pinRevision: number, filterKey: string | undefined, moving: () => boolean) {
      const explicit = revision !== pinRevision || filter !== filterKey;
      if (display && !explicit && events === source) {
        if (!waiting || moving()) {
          if (!waiting && activeIndex !== display.activeIndex) display = { events:display.events, activeIndex };
          return display;
        }
      }
      source = events;
      revision = pinRevision;
      filter = filterKey;
      const structural = display && (events.length !== display.events.length ||
        events.some((event, index) => event.id !== display!.events[index]?.id));
      waiting = !!(display && !explicit && structural && moving());
      if (waiting && display) {
        const current = new Map(events.map(event => [event.id, event]));
        display = { events: display.events.map(event => current.get(event.id) ?? event), activeIndex: display.activeIndex };
      } else {
        display = { events, activeIndex };
      }
      return display;
    },
  };
}
