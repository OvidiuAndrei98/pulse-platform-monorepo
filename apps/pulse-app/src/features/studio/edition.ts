import { isNativePlatform } from "@/lib/native/platform";
import { canGoBack } from "@/lib/navigation/state";

export type EditionOrigin = "studio" | "studio-events" | "studio-account";

// Only pop to a known caller. A shared URL can open directly on any subpage.
export function returnToEdition(router: { back(): void; replace(path: string): void }, href: string) {
  if (canGoBack(previous => previous === href)) router.back();
  else router.replace(href);
}

export function reportLink(id: string, view: "social" | "method" | "scans", fromEvent = false) {
  return "/studio/report?eventId=" + encodeURIComponent(id) + "&view=" + view + (fromEvent ? "&from=event" : "");
}

export function adminLink(id: string, from: EditionOrigin = "studio-events") {
  return "/studio/manage?eventId=" + encodeURIComponent(id) + "&from=" + from;
}

export function editionOrigin(value: string | null): EditionOrigin {
  return value === "studio" || value === "studio-account" ? value : "studio-events";
}

export function editionParent(id: string, params: { get(key: string): string | null }) {
  const from = params.get("from");
  const origin = editionOrigin(params.get("origin"));
  if (from === "event") return manageLink(id, origin);
  if (from === "operations" || from === "entry-settings") return adminLink(id, origin) + "&view=" + from;
}

export function manageLink(id: string, from: EditionOrigin = "studio") {
  return "/studio/event?eventId=" + encodeURIComponent(id) + "&from=" + from;
}

export function editLink(id: string, from: "manage" | "event" | "studio" = "event") {
  return "/studio/editor?eventId=" + encodeURIComponent(id) + "&from=" + from;
}

export function deskLink(id: string, fromEvent = false) {
  return "/studio/desk?eventId=" + encodeURIComponent(id) + (fromEvent ? "&from=event" : "");
}

export function entryLink(id: string, action: "scan" | "team" | "offline", from?: "scans" | "event") {
  if (action === "team") return "/studio/team?eventId=" + encodeURIComponent(id) + (from ? "&from=" + from : "");
  if (!isNativePlatform() || action !== "scan") return "/studio/scan?eventId=" + encodeURIComponent(id) + "&action=" + action + (from ? "&from=" + from : "");
  return "/dashboard/ticket-validation?eventId=" + encodeURIComponent(id) + "&from=studio&action=" + action;
}

export function numberText(value: number | undefined | null, language: string) {
  if (value == null || !Number.isFinite(value)) return "—";
  return value.toLocaleString(language, { minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 });
}
