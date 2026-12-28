const sections = [
  "overview", "studio", "events", "new", "scanner", "wardrobe", "finance", "invoicing",
  "profile", "purchases", "promotions", "event", "edit", "company", "agreement", "stripe-info",
  "stripe", "documents", "manage", "team", "scans", "social", "offline", "method", "template",
] as const;

export function studioSection(value?: string, returning?: "connect" | "promotion") {
  if (returning === "connect") return "stripe";
  if (returning === "promotion") return "promotions";
  if (value === "scan") return "scanner";
  if (value === "account") return "studio";
  return sections.find(section => section === value) ?? "overview";
}
export type StudioSection = ReturnType<typeof studioSection>;
