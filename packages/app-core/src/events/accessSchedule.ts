import { venueInstants, venueTime, wallTime } from "./dateTimeValues";
import { sameEditorValues } from "./editorSections";
import type { EventProgram } from "./program";

type Limits = { accessStartsAt?: string; accessEndsAt?: string };
type Edition = Limits & { startTime: string; endTime: string; program?: EventProgram };
export const accessFields = ["accessStartsAt", "accessEndsAt"] as const;
type Name = typeof accessFields[number];

/** The picker works in venue time. Only an explicit DST choice stores an instant in a draft. */
export function accessPicker(value: string) {
  const local = value.length > 16 ? wallTime(value) : value;
  const choices = venueInstants(local);
  return {
    local,
    choices: choices.length === 2 ? choices.map(instant => {
      const offset = (Date.parse(local + ":00Z") - Date.parse(instant)) / 3600000;
      return { instant, label: "UTC+" + String(offset).padStart(2, "0") + ":00" };
    }) : [],
    skipped: local.length === 16 && !choices.length,
  };
}

export function accessValue(draft: Edition, field: Name) {
  return draft[field] ?? (field === "accessStartsAt" ? draft.startTime : draft.endTime);
}

export function accessSummary(draft: Edition) {
  return accessFields.map(field => {
    const value = accessValue(draft, field);
    const { local, choices } = accessPicker(value);
    const selected = choices.find(choice => choice.instant === value);
    return [local.replace("T", " "), selected?.label].filter(Boolean).join(" ");
  }).join(" – ");
}

export function scheduleChanged(initial: Edition, draft: Edition) {
  return accessFields.some(field => initial[field] !== draft[field]) ||
    initial.startTime !== draft.startTime || initial.endTime !== draft.endTime ||
    !sameEditorValues(initial.program, draft.program);
}

/** Validate against resolved absolute times, never the device-local clock. */
export function resolveAccess(draft: Edition, normalized: Edition, original?: Edition) {
  const errors: Partial<Record<Name, string>> = {};
  const limits: Limits = {};
  if (original && !original.accessStartsAt && !original.accessEndsAt &&
      draft.accessStartsAt == null && draft.accessEndsAt == null) return { limits, errors };
  for (const field of accessFields) {
    const fallback = field === "accessStartsAt" ? normalized.startTime : normalized.endTime;
    const raw = draft[field];
    if (raw == null) {
      limits[field] = fallback;
      continue;
    }
    const picker = accessPicker(raw);
    limits[field] = picker.choices.some(item => item.instant === raw)
      ? raw : venueTime(raw, original?.[field]);
    if (!limits[field]) errors[field] = picker.skipped ? "studioFlow.editor.skipped" : "studioFlow.editor.dst";
  }
  const first = Date.parse(limits.accessStartsAt ?? ""), last = Date.parse(limits.accessEndsAt ?? "");
  if (first >= last || last > Date.parse(normalized.endTime)) errors.accessEndsAt = "studioFlow.editor.invalidAccess";
  for (const session of normalized.program?.sessions ?? []) {
    if (session.cancelled) continue;
    if (first >= Date.parse(session.lastEntryAt ?? session.endTime)) errors.accessStartsAt = "studioFlow.editor.emptySession";
    if (last <= Date.parse(session.startTime)) errors.accessEndsAt = "studioFlow.editor.emptySession";
  }
  return { limits, errors };
}

/** Public times use the same event zone even on a phone visiting from abroad. */
export function accessHours(event: Limits, language: string) {
  if (!event.accessStartsAt || !event.accessEndsAt) return "";
  const locale = language.startsWith("ro") ? "ro-RO" : "en-GB";
  const label = (value: string) => {
    const local = wallTime(value);
    if (!local) return "";
    const date = new Date(local.slice(0, 10) + "T12:00Z");
    const day = date.toLocaleDateString(locale, { day: "numeric", month: "short", timeZone: "UTC" });
    const offset = accessPicker(local).choices.find(option => Date.parse(option.instant) === Date.parse(value));
    return [day, local.slice(11), offset?.label].filter(Boolean).join(" ");
  };
  return label(event.accessStartsAt) + " – " + label(event.accessEndsAt);
}
