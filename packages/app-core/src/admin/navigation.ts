export const sections = {
  overview: ["Acum", "Now"],
  alerts: ["Alerte", "Alerts"],
  search: ["Caută", "Search"],
  more: ["Mai mult", "More"],
  organizers: ["Organizatori", "Organizers"],
  verifications: ["Verificări", "Verifications"],
  venues: ["Verificări cluburi", "Club reviews"],
  events: ["Evenimente", "Events"],
  orders: ["Comenzi și bilete", "Orders & tickets"],
  cancellations: ["Anulări", "Cancellations"],
  refunds: ["Restituiri", "Refunds"],
  invoices: ["Facturi promovare", "Promotion invoices"],
  commissions: ["Comisioane", "Commissions"],
  errors: ["Erori aplicație", "Application errors"],
  reports: ["Situație financiară", "Financial reports"],
  summary: ["Raport zilnic", "Daily summary"],
  users: ["Utilizatori", "Users"],
  promotions: ["Promovări", "Promotions"],
  health: ["Stare tehnică", "System health"],
  team: ["Echipă", "Team"],
  audit: ["Jurnal", "Audit log"],
  rules: ["Reguli și livrări", "Rules & delivery"],
  controls: ["Intervenții", "Controls"],
  "style-guide": ["Stiluri", "Style guide"],
} as const;
export type AdminSection = keyof typeof sections;
export const adminSections = Object.keys(sections) as AdminSection[];
export const adminLabel = (key: AdminSection, ro: boolean) =>
  sections[key][ro ? 0 : 1];
export const canOpenSection = (section: AdminSection, permissions: readonly string[]) =>
  section === "more" || permissions.includes(section === "venues" ? "venueVerifications" : section);
export const adminHref = (s: AdminSection) =>
  s === "overview" ? "/admin" : "/admin/" + s;
export const adminSection = (value: unknown): AdminSection =>
  adminSections.includes(value as AdminSection)
    ? (value as AdminSection)
    : "overview";
export const tabs: AdminSection[] = ["overview", "alerts", "search", "more"];
export const groups: { title: [string, string]; items: AdminSection[] }[] = [
  {
    title: ["Operațiuni", "Operations"],
    items: ["overview", "alerts", "events", "orders", "users"],
  },
  {
    title: ["Parteneri", "Partners"],
    items: ["organizers", "verifications", "venues", "promotions"],
  },
  {
    title: ["Financiar", "Finance"],
    items: [
      "reports",
      "refunds",
      "cancellations",
      "invoices",
      "commissions",
      "summary",
    ],
  },
  {
    title: ["Sistem", "System"],
    items: [
      "health",
      "errors",
      "team",
      "rules",
      "controls",
      "audit",
      "style-guide",
    ],
  },
];
