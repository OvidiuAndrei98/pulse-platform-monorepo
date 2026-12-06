import { CalendarDays, Check, ChevronDown, MapPin, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useTranslation } from "react-i18next";
import { cityCenters, eventCities } from "@packages/app-core/events/constants";
import {
  atmospheres, dateFilterLabels, eventTypes, filterOptionLabel, maximumDistance,
  otherMusic, primaryMusic, settings, setDiscoverySetting, toggleDiscoveryOption,
} from "@packages/app-core/events/discoveryFilters";
import type { EventFilters } from "@packages/app-core/events/types";
import { ActionButton } from "@/components/ui/ActionButton";
import { DrawerTitle } from "@/components/ui/drawer";
import { DiscoveryCalendar } from "./DiscoveryCalendar";
import s from "./discoveryFilters.module.css";

type Props = {
  filters: EventFilters;
  onChange: (filters: EventFilters) => void;
  onClose: () => void;
  onReset: () => void;
  onApply: () => void;
  distanceReady: boolean;
  error: boolean;
  modal?: boolean;
};

export function EventFiltersPanel({ filters, onChange, onClose, onReset, onApply, distanceReady, error, modal = false }: Props) {
  const { t, i18n } = useTranslation();
  const [dates, setDates] = useState(false);
  const [location, setLocation] = useState(false);
  const [genres, setGenres] = useState(false);
  const [types, setTypes] = useState(false);
  const [more, setMore] = useState(false);
  const dateRow = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (error) {
      setDates(true);
      dateRow.current?.focus();
    }
  }, [error]);
  const gps = !filters.city && distanceReady && filters.distance > 0;
  const place = filters.city || t(gps ? "filters.currentLocation" : "filters.allCities");
  const hiddenCount = otherMusic.filter(value => filters.categories.includes(value)).length;
  const selectedTypes = eventTypes.filter(value => filters.categories.includes(value));
  const selectCount = filters.vibes.length;
  const caption = (values: string[]) => values.length <= 1
    ? values.map(value => t(filterOptionLabel(value))).join("") || t("filters.any")
    : t("filters.selected", { count: values.length });
  const dateLabel = filters.date === "Custom" && filters.dateFrom
    ? [filters.dateFrom, filters.dateTo === filters.dateFrom ? undefined : filters.dateTo].filter(Boolean)
      .map(day => new Intl.DateTimeFormat(i18n.language, { day: "numeric", month: "short", timeZone: "UTC" })
        .format(new Date(day + "T12:00:00Z"))).join(" – ")
    : filters.date === "Tomorrow" || filters.date === "Next week" ? t(dateFilterLabels[filters.date]) : "";
  const setDate = (date: keyof typeof dateFilterLabels) => {
    onChange({ ...filters, date, dateFrom: undefined, dateTo: undefined });
    setDates(false);
  };
  const options = (values: readonly string[], key: "categories" | "vibes") => values.map(value =>
    <Chip key={value} active={filters[key].includes(value)}
      onClick={() => onChange({ ...filters, [key]: toggleDiscoveryOption(filters[key], value) })}>
      {t(filterOptionLabel(value))}
    </Chip>,
  );

  const Title = modal ? "h2" : DrawerTitle;
  return <>
    {!modal && <div className={s.handle} data-testid="sheet-handle" aria-hidden />}
    <header className={s.header}>
      <Title className={s.title}>{t("filters.title")}</Title>
      <button type="button" className={s.reset} onClick={() => { onReset(); setDates(false); setLocation(false); }}>{t("common.reset")}</button>
      <button type="button" className={s.close} data-testid="filters-close" aria-label={t("common.close")} onClick={onClose}><X size={19} aria-hidden /></button>
    </header>
    <div className={s.body} data-testid="filters-scroll">
      <section>
        <h3>{t("filters.when")}</h3>
        <div className={s.chips}>{(["See all", "Tonight", "This weekend"] as const).map(date =>
          <Chip key={date} active={filters.date === date} onClick={() => setDate(date)}>{t(dateFilterLabels[date])}</Chip>,
        )}</div>
        <button ref={dateRow} type="button" className={s.row} data-testid="filters-calendar-toggle" aria-expanded={dates}
          aria-controls="filters-dates" onClick={() => setDates(value => !value)}>
          <CalendarDays size={16} aria-hidden /><span>{t("filters.chooseDatesAction")}</span>
          {dateLabel && <span className={s.value}>{dateLabel}</span>}<ChevronDown size={16} aria-hidden />
        </button>
        <Disclosure id="filters-dates" open={dates}>
          <div className={s.chips}>{(["Tomorrow", "Next week"] as const).map(date =>
            <Chip key={date} active={filters.date === date} onClick={() => setDate(date)}>{t(dateFilterLabels[date])}</Chip>,
          )}</div>
          <DiscoveryCalendar from={filters.dateFrom} to={filters.dateTo} onChange={(dateFrom, dateTo) =>
            onChange({ ...filters, date: dateFrom ? "Custom" : "See all", dateFrom, dateTo })} />
        </Disclosure>
      </section>
      <section>
        <button type="button" className={s.row} data-testid="discovery-city-field" aria-expanded={location}
          aria-controls="filters-location" onClick={() => setLocation(value => !value)}>
          <MapPin size={17} aria-hidden /><span className={s.sectionLabel}>{t("filters.location")}</span>
          <span className={s.value}>{place}</span><ChevronDown size={16} aria-hidden />
        </button>
        <Disclosure id="filters-location" open={location}>
          <div className={s.chips} data-testid="discovery-city-field-options">
            <Chip active={!filters.city && !gps} onClick={() => { onChange({ ...filters, city: "", distance: 0 }); setLocation(false); }}>{t("filters.allCities")}</Chip>
            {gps && <Chip active onClick={() => setLocation(false)}>{t("filters.currentLocation")}</Chip>}
            {eventCities.map(city => <Chip key={city} active={city === filters.city}
              onClick={() => { onChange({ ...filters, city }); setLocation(false); }}>{city}</Chip>)}
          </div>
        </Disclosure>
        {(Boolean(cityCenters[filters.city]) || gps) && <label className={s.distance}>
          <span>{t(gps ? "filters.currentDistance" : "filters.cityDistance")}</span>
          <strong>{filters.distance ? t("filters.distanceValue", { distance: filters.distance }) : t("filters.anyDistance")}</strong>
          <input data-vaul-no-drag data-testid="filter-distance" type="range" min={0} max={maximumDistance} value={filters.distance}
            aria-valuetext={filters.distance ? t("filters.distanceValue", { distance: filters.distance }) : t("filters.anyDistance")}
            onChange={event => onChange({ ...filters, distance: Number(event.target.value) })} />
        </label>}
      </section>
      <section>
        <div className={s.sectionHeading}>
          <h3>{t("filters.music")}</h3>
          <button type="button" className={s.moreLink} aria-expanded={genres} aria-controls="filters-genres" onClick={() => setGenres(value => !value)}>
            {t("filters.allGenres")}{hiddenCount > 0 && ` · ${t("filters.selected", { count: hiddenCount })}`}
          </button>
        </div>
        <div className={s.chips}>{options(primaryMusic, "categories")}</div>
        <Disclosure id="filters-genres" open={genres}><div className={`${s.chips} ${s.expanded}`}>{options(otherMusic, "categories")}</div></Disclosure>
      </section>
      <section>
        <button type="button" className={s.row} aria-expanded={types} aria-controls="filters-event-types" onClick={() => setTypes(value => !value)}>
          <span className={s.sectionLabel}>{t("filters.eventType")}</span><span className={s.value}>{caption(selectedTypes)}</span><ChevronDown size={16} aria-hidden />
        </button>
        <Disclosure id="filters-event-types" open={types}><div className={s.chips}>{options(eventTypes, "categories")}</div></Disclosure>
      </section>
      <section>
        <button type="button" className={s.row} aria-expanded={more} aria-controls="filters-more" onClick={() => setMore(value => !value)}>
          <span className={s.sectionLabel}>{t("filters.moreFilters")}</span><span className={s.value}>{selectCount ? t("filters.selected", { count: selectCount }) : t("filters.any")}</span>
          <ChevronDown size={16} aria-hidden />
        </button>
        <Disclosure id="filters-more" open={more}>
          <h4>{t("filters.atmosphere")}</h4>
          <div className={s.chips}>{options(atmospheres, "vibes")}</div>
          <h4>{t("filters.setting")}</h4>
          <div className={s.chips}>
            <Chip active={!settings.some(value => filters.vibes.includes(value))} onClick={() => onChange(setDiscoverySetting(filters, ""))}>{t("filters.any")}</Chip>
            {settings.map(value => <Chip key={value} active={filters.vibes.includes(value)} onClick={() => onChange(setDiscoverySetting(filters, value))}>{t(filterOptionLabel(value))}</Chip>)}
          </div>
        </Disclosure>
      </section>
    </div>
    <footer className={s.footer}>
      {error && <p role="alert">{t("filters.chooseRangeEnd")}</p>}
      <ActionButton type="button" data-testid="apply-filters" className={s.apply} onClick={onApply}>{t("filters.showEvents")}</ActionButton>
    </footer>
  </>;
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" aria-pressed={active} onClick={onClick} className={s.chip}>
    <Check aria-hidden size={12} className={active ? "" : s.invisible} />{children}
  </button>;
}

function Disclosure({ id, open, children }: { id: string; open: boolean; children: React.ReactNode }) {
  const reduced = useReducedMotion();
  return <div id={id} inert={!open}>
    <AnimatePresence initial={false}>
      {open && <motion.div initial={{ height: 0 }} animate={{ height: "auto" }} exit={{ height: 0 }}
        transition={{ duration: reduced ? 0 : .2, ease: [0.2, 0, 0, 1] }} className={s.disclosure}>{children}</motion.div>}
    </AnimatePresence>
  </div>;
}
