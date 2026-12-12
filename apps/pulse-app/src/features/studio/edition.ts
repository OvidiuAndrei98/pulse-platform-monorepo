import { routeForPlatform } from "@/lib/native/navigation";
import { isNativePlatform } from "@/lib/native/platform";

export function reportLink(id: string, view: "social" | "method" | "scans", fromEvent = false) {
  return "/studio/report?eventId=" + encodeURIComponent(id) + "&view=" + view + (fromEvent ? "&from=event" : "");
}

export function dashboardLink(id: string, from: "studio" | "studio-events" | "studio-account" = "studio") {
  return routeForPlatform("/dashboard/events/" + encodeURIComponent(id) + "?from=" + from);
}

export function adminLink(id: string, from: "studio" | "studio-events" | "studio-account" = "studio-events") {
  return "/studio/manage?eventId=" + encodeURIComponent(id) + "&from=" + from;
}

export function manageLink(id: string, from: "studio" | "studio-events" | "studio-account" = "studio") {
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
