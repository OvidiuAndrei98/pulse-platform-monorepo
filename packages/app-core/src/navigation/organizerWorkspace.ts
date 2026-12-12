export const ORGANIZER_SIDEBAR_WIDTH = 240;
export const ORGANIZER_DESKTOP_MIN_WIDTH = 1024;
export const ORGANIZER_CONTENT_WIDTH = 1120;

export const organizerNavigation = [
  { label: 'organization', items: ['overview', 'events', 'promotions'] },
  { label: 'operations', items: ['scanner', 'wardrobe'] },
  { label: 'financial', items: ['finance', 'invoicing'] },
  { label: 'account', items: ['profile', 'purchases'] },
] as const;

export const organizerDestinations = {
  overview: { path: '/dashboard', label: 'dashboard' },
  events: { path: '/dashboard/events', label: 'events' },
  promotions: { path: '/dashboard/promotions', label: 'promotions' },
  scanner: { path: '/dashboard/ticket-validation', label: 'ticketValidation' },
  wardrobe: { path: '/dashboard/wardrobe', label: 'wardrobe' },
  finance: { path: '/dashboard/finance', label: 'finance' },
  invoicing: { path: '/dashboard/invoicing', label: 'invoicing' },
  profile: { path: '/dashboard/profile', label: 'profile' },
  purchases: { path: '/dashboard/purchases', label: 'purchases' },
} as const;

export type OrganizerDestination = keyof typeof organizerDestinations;

export const studioTabs = ["overview", "events", "scanner", "wardrobe", "studio"] as const;
export const studioGroups = [
  { label: "organization", items: ["promotions", "finance", "invoicing"] },
  { label: "account", items: ["profile", "purchases"] },
] as const;

export function studioTabFor(section: string) {
  if (section === "overview" || section === "scanner" || section === "wardrobe") return section;
  if (["events", "new", "edit", "event"].includes(section)) return "events";
  return "studio";
}

export function isOrganizerWorkspacePath(path: string) {
  return path === '/dashboard' || path.startsWith('/dashboard/') ||
    path === '/studio' || path.startsWith('/studio/');
}
