import { consoleTerms } from "./consoleTerms";
import type { components } from "@packages/api-client/schema";
import { adminSection, adminLabel, type AdminSection } from "./navigation";
type Schema = components["schemas"];
export type Access = Schema["AdminAccess"];
export type Row = Schema["AdminEntry"];
export type Filter = Schema["AdminFilter"];
export type Command = Schema["AdminTransition"];
export type Dataset = Schema["AdminDataset"];
export type Transport = (
  op: "access" | "inspect" | "transition",
  body: Filter | Command | { code?: string },
  signal: AbortSignal,
) => Promise<unknown>;
export type Go = (section: AdminSection, id?: string) => void;
export const legacy = [
  "organizers",
  "verifications",
  "cancellations",
  "refunds",
  "invoices",
  "commissions",
  "errors",
  "style-guide",
];
export const idOK = (id?: string) =>
  !!id && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id);
export function label(key: string, ro: boolean) {
  const item = Object.hasOwn(terms, key) ? terms[key] : undefined;
  return item
    ? item[ro ? 0 : 1]
    : adminSection(key) === key
      ? adminLabel(key, ro)
      : key;
}
export const terms: Record<string, [string, string]> = {
  verified: ["Confirmat", "Verified"],
  recheck: ["Verifică din nou", "Check again"],
  denied: ["Nu ai acces la această secțiune.", "This section is restricted."],
  unconfigured: [
    "Acces indisponibil. Lipsește înscrierea MFA.",
    "Access unavailable. MFA enrollment required.",
  ],
  testSetup: [
    "Accesul Admin pentru test nu este configurat pentru acest cont.",
    "Test admin access hasn't been set up for this account.",
  ],
  ownAccountId: ["ID-ul contului tău", "Your account ID"],
  mfa: ["Cod din aplicația de autentificare", "Authenticator code"],
  badCode: [
    "Cod invalid sau deja folosit. Așteaptă următorul cod.",
    "Invalid or used code. Wait for the next one.",
  ],
  failed: [
    "Verificarea a eșuat. Verifică starea înainte de a reîncerca.",
    "Could not verify. Check the current state before retrying.",
  ],
  loading: ["Se încarcă…", "Loading…"],
  empty: [
    "Niciun rezultat pentru această selecție.",
    "No results for this selection.",
  ],
  saved: ["Acțiune înregistrată", "Action recorded"],
  refresh: ["Actualizează", "Refresh"],
  test: ["Test", "Test"],
  live: ["Producție", "Live"],
  unknown: ["Necunoscut", "Unknown"],
  moreResults: ["Înainte", "Next"],
  previous: ["Înapoi", "Back"],
  online: ["Conectat", "Online"],
  expired: ["Sesiunea admin a expirat", "Admin session expired"],
  monitor: ["Monitorizare neverificată", "Monitoring unverified"],
  checked: ["Actualizat", "Updated"],
  liveNow: ["În desfășurare", "Live now"],
  scanned: ["Bilete scanate", "Tickets scanned"],
  confirm: ["Confirmă", "Confirm"],
  cancel: ["Renunță", "Cancel"],
  reason: ["Motiv fără date personale", "Reason without personal data"],
  change: ["Schimbare", "Change"],
  object: ["Obiect", "Object"],
  role: ["Modifică rolul", "Change role"],
  revokeSessions: ["Revocă sesiunile", "Revoke sessions"],
  owner: ["Proprietar", "Owner"],
  finance: ["Financiar", "Finance"],
  technical: ["Tehnic", "Technical"],
  support: ["Suport", "Support"],
  moderator: ["Moderator", "Moderator"],
  revoked: ["Revocat", "Revoked"],
  unassigned: ["Nealocat", "Unassigned"],
  configured: ["Configurat", "Configured"],
  stagingSession: ["Sesiune de test", "Test session"],
  stale: [
    "Date vechi. Reîncarcă înainte de a continua.",
    "Stale data. Refresh before continuing.",
  ],
  offline: [
    "Fără internet. Comenzile sunt oprite.",
    "Offline. Actions paused.",
  ],
  lookup: ["ID, referință sau email exact", "Exact ID, reference or email"],
  all: ["Toate", "All"],
};
export function needsTestSetup(access?: Access) {
  return access?.state === "unconfigured" && access.environment === "test";
}
export function accessData(value: unknown) {
  const a = value as Access;
  if (
    !a ||
    !Array.isArray(a.permissions) ||
    (a.stagingSession !== undefined && typeof a.stagingSession !== "boolean") ||
    (a.stagingSession && (a.environment !== "test" || a.state !== "verified")) ||
    !["mfa", "verified", "unconfigured", "denied"].includes(a.state) ||
    !["test", "live", "unknown"].includes(a.environment)
  )
    throw Error("access");
  if (a.state === "verified" && !(Date.parse(a.expires || "") > Date.now()))
    throw Error("expired");
  return a;
}
export function formatValue(key: string, val: string, ro: boolean) {
  if (!val) return label("unknown", ro);
  if (
    key.endsWith("Bani") &&
    /^-?\d+$/.test(val) &&
    Number.isSafeInteger(Number(val))
  )
    return (
      (Number(val) / 100).toLocaleString(ro ? "ro-RO" : "en-GB", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }) + " RON"
    );
  if (/^\d{4}-\d\d-\d\dT/.test(val) && Number.isFinite(Date.parse(val)))
    return new Date(val).toLocaleString(ro ? "ro-RO" : "en-GB", {
      timeZone: "Europe/Bucharest",
      dateStyle: "short",
      timeStyle: "short",
    });
  return label(val, ro);
}
export function teamActions(row: Row, a: Access, user: string) {
  return row.kind === "member" &&
    a.permissions.includes("manage") &&
    row.id !== user
    ? ["role", "revokeSessions"]
    : [];
}
export const roles = [
  "owner",
  "finance",
  "technical",
  "moderator",
  "support",
  "revoked",
];
export const blankId = "00000000-0000-0000-0000-000000000000";
export const urgent = (r: Row) =>
  r.severity === "critical" || r.severity === "urgent";
export class ConsoleModel {
  position = 0;
  private generation = 0;
  private pending?: AbortController;
  data?: Dataset;
  busy = false;
  error = "";
  notice = "";
  command?: Command;
  selected?: Row;
  preview?: Row;
  state: Filter;
  constructor(
    public api: Transport,
    public access: Access,
    public user: string,
    private update: () => void,
    seed: Filter,
  ) {
    this.state = seed;
  }
  get fresh() {
    return (
      this.data &&
      Math.abs(Date.now() - Date.parse(this.data.checkedAt)) < 120000
    );
  }
  get canWrite() {
    return !this.busy && !!this.fresh && !this.error;
  }
  dispose() {
    this.generation++;
    this.pending?.abort();
    this.busy = false;
  }
  async send(
    t?: Command,
    download?: (csv: string, current: () => boolean) => Promise<void>,
  ) {
    if (this.busy || (t && !this.canWrite)) return;
    const epoch = ++this.generation;
    this.busy = true;
    this.error = "";
    this.notice = "";
    this.update();
    const controller = (this.pending = new AbortController());
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      if (download) {
        const data = (await this.api(
          "inspect",
          { ...this.state, domain: "export" },
          controller.signal,
        )) as Dataset;
        const current = () =>
          epoch === this.generation &&
          Date.parse(this.access.expires || "") > Date.now();
        if (!current()) return;
        if (!data.csv) throw Error();
        await download(data.csv, current);
        return;
      }
      if (t) {
        const result = (await this.api(
          "transition",
          t,
          controller.signal,
        )) as Dataset;
        if (epoch !== this.generation) return;
        if (t.action === "preview") {
          const preview = result.rows?.[0];
          if (!idOK(preview?.target)) throw Error();
          this.preview = preview;
          this.command = { ...t, action: "activate", value: preview!.target };
          return;
        }
        this.command = undefined;
        this.preview = undefined;
        this.notice = "saved";
        if (result.rows?.length) {
          this.data = result;
          return;
        }
      }
      const data = (await this.api(
        "inspect",
        this.state,
        controller.signal,
      )) as Dataset;
      if (epoch !== this.generation) return;
      if (
        !Array.isArray(data?.rows) ||
        !Number.isFinite(Date.parse(data.checkedAt))
      )
        throw Error();
      this.data = data;
    } catch (e) {
      if (epoch === this.generation) {
        const code = (e as { status?: number })?.status;
        if (code === 401 || code === 403) {
          this.data = undefined;
          this.selected = undefined;
          this.state = { view: this.state.view };
        }
        this.error =
          code === 400
            ? "invalid"
            : code === 401 || code === 403
              ? "denied"
              : code === 409
                ? "stale"
                : (globalThis as { navigator?: { onLine?: boolean } }).navigator
                      ?.onLine === false
                  ? "offline"
                  : "failed";
        this.command = undefined;
        this.preview = undefined;
      }
    } finally {
      clearTimeout(timer);
      if (epoch === this.generation) {
        this.busy = false;
        this.update();
      }
    }
  }
  filter(p: Partial<Filter>) {
    if (this.busy) return;
    this.state = { ...this.state, ...p, page: p.page ?? 0 };
    this.selected = undefined;
    this.data = undefined;
    void this.send();
  }
  change(t?: Command) {
    if (t?.action === "preview" && t.options?.decision === "configure") {
      const p = t.options;
      if (p.audience === "platform") p.subject = "";
      if (p.mode === "feature") p.module = "groupBooking";
      else if (p.module === "groupBooking") p.module = "sales";
      if (p.module !== "promotion" && p.audience === "campaign") {
        p.audience = "events";
        p.subject = "";
      }
    }
    if (!t) this.preview = undefined;
    this.command = t;
    this.update();
  }
  start(r: Row, action: string) {
    if (["configure", "resume", "rollback"].includes(action)) {
      const now = Date.now(),
        admin = this.access.permissions.includes("manage");
      this.change({
        action: "preview",
        id: r.id,
        revision: r.revision ?? 0,
        reason: "",
        until: new Date(now + 3600000).toISOString(),
        options:
          action === "configure"
            ? {
                decision: action,
                mode: admin ? "maintenance" : "feature",
                module: admin ? "sales" : "groupBooking",
                audience: "events",
                subject: "",
                percentage: "100",
                starts_at: new Date(now).toISOString(),
                message_ro: "Operațiune indisponibilă temporar.",
                message_en: "Temporarily unavailable.",
              }
            : { decision: action },
      });
      return;
    }
    this.change({
      action,
      id: r.id,
      revision: r.revision ?? 0,
      options: ["limits", "recipient"].includes(action)
        ? Object.fromEntries((r.facts || []).map((v) => [v.key, v.value]))
        : undefined,
      reason: "",
      value: action === "role" ? r.state : "",
    });
  }
}

Object.assign(terms, consoleTerms, {
  heartbeat: ["Ultima evaluare", "Last evaluation"],
  environmentMissing: [
    "Mediu neconfirmat. Indicatorii live sunt suspendați.",
    "Environment not confirmed. Live metrics paused.",
  ],
  liveUnavailable: [
    "Evenimentele live nu au putut fi verificate.",
    "Live events could not be verified.",
  ],
  costs: ["Costuri directe", "Direct costs"],
  shortfallBani: ["Sold de verificat", "Shortfall for review"],
  retainedBani: ["Comision reținut", "Retained commission"],
  mailDelay: ["Trimiterea biletelor întârzie", "Ticket delivery delayed"],
  invalid: [
    "Verifică formatul câmpurilor, perioada și motivul.",
    "Check field formats, date range and reason.",
  ],
  profile: ["Profil", "Account"],
  logout: ["Ieșire", "Sign out"],
  back: ["Înapoi", "Back"],
  filter: ["Filtre", "Filters"],
  apply: ["Aplică", "Apply"],
  environment: ["Mediu", "Environment"],
  severity: ["Prioritate", "Severity"],
  scope: ["Stare", "Status"],
  domain: ["Domeniu", "Domain"],
  assignee: ["Responsabil", "Assignee"],
  mine: ["Ale mele", "Mine"],
  resolved: ["Rezolvate", "Resolved"],
  open: ["Deschise", "Open"],
  claimed: ["Preluat", "Assigned"],
  snoozed: ["Amânat", "Snoozed"],
  justified: ["Justificat", "Justified"],
  critical: ["Critic", "Critical"],
  urgent: ["Urgent", "Urgent"],
  warning: ["Atenție", "Warning"],
  details: ["Detalii", "Details"],
  event: ["ID eveniment", "Event ID"],
  organizer: ["ID organizator", "Organizer ID"],
  claim: ["Preia cazul", "Take case"],
  justify: ["Justifică", "Justify"],
  resolve: ["Rezolvă", "Resolve"],
  snooze: ["Amână", "Snooze"],
  until: ["Până la (ISO cu fus orar)", "Until (ISO with time zone)"],
  start: ["Început (AAAA-LL-ZZ)", "From (YYYY-MM-DD)"],
  end: ["Sfârșit inclusiv", "Through"],
  currency: ["Monedă", "Currency"],
  value: ["Valoare", "Value"],
  resend: ["Retrimite biletele existente", "Resend existing tickets"],
  export: ["Export CSV", "Export CSV"],
  day: ["Zi", "Day"],
  week: ["Săptămână", "Week"],
  month: ["Lună", "Month"],
  custom: ["Interval", "Custom"],
  recipient: ["Destinatar", "Recipient"],
  offline: ["Conexiune întreruptă", "Offline"],
  inbox: ["Mesajele mele", "My inbox"],
  history: ["Istoric", "History"],
  payment: ["Plată", "Payment"],
  refund: ["Rambursare", "Refund"],
  invites: ["Invitații", "Invitations"],
  access: ["Acces", "Entry"],
  storage: ["Garderobă", "Cloakroom"],
  reauth: ["Reconfirmă accesul", "Reauthenticate"],
});
export type Field = { key: string; choices?: string[] };
export function filters(view: string): Field[] {
  const environment = {
    key: "environment",
    choices: ["test", "live", "unknown"],
  };
  switch (view) {
    case "alerts":
      return [
        {
          key: "scope",
          choices: [
            "open",
            "mine",
            "unassigned",
            "snoozed",
            "resolved",
            "inbox",
          ],
        },
        environment,
        { key: "severity", choices: ["critical", "urgent", "warning"] },
        {
          key: "domain",
          choices: [
            "payment",
            "refund",
            "invites",
            "access",
            "storage",
            "delivery",
            "promotion",
            "technical",
          ],
        },
        { key: "organizer" },
        { key: "event" },
        { key: "assignee" },
      ];
    case "controls":
      return [{ key: "scope", choices: ["history"] }];
    case "summary":
      return [{ key: "scope", choices: ["history", "preview"] }];
    case "reports":
      return [
        { key: "scope", choices: ["day", "week", "month", "custom"] },
        { key: "start" },
        { key: "end" },
        environment,
        { key: "currency" },
        { key: "organizer" },
        { key: "event" },
      ];
    case "orders":
      return [
        environment,
        { key: "event" },
        { key: "organizer" },
        { key: "start" },
        { key: "end" },
        { key: "currency" },
      ];
    case "events":
      return [{ key: "organizer" }, { key: "event" }];
    default:
      return [];
  }
}
export function actions(row: Row, a: Access, user: string) {
  if (row.kind === "registry" && a.permissions.includes("flag"))
    return ["configure"];
  if (
    row.kind === "policy" &&
    a.permissions.includes("flag") &&
    (a.permissions.includes("manage") || row.title === "groupBooking")
  )
    return row.state === "resumed" ? ["rollback"] : ["resume", "rollback"];
  if (
    row.kind === "incident" &&
    ["payment", "refund"].includes(row.title) &&
    !a.permissions.includes("financial")
  )
    return [];
  if (
    row.kind === "incident" &&
    a.permissions.includes("claim") &&
    !["resolved", "justified"].includes(row.state)
  ) {
    if (!row.owner) return ["claim"];
    if (row.owner === user)
      return row.facts?.some((f) => f.key === "cleared" && f.value)
        ? ["resolve"]
        : [
            "snooze",
            ...(row.state === "snoozed" ? ["claim"] : []),
            ...(["payment", "refund"].includes(row.title) ? [] : ["justify"]),
          ];
  }
  if (
    row.kind === "mail" &&
    row.state === "retryable" &&
    a.permissions.includes("resend")
  )
    return ["resend"];
  if (
    ["limits", "recipient"].includes(row.kind) &&
    a.permissions.includes("manage")
  )
    return [row.kind];
  return teamActions(row, a, user);
}
export function fields(t: Command, a?: Access): Field[] {
  if (t.action === "activate") return [];
  if (t.action === "preview" && t.options?.decision === "configure") {
    const feature = t.options.mode === "feature";
    return [
      {
        key: "mode",
        choices: a?.permissions.includes("manage")
          ? ["maintenance", "emergency", "feature"]
          : ["feature"],
      },
      {
        key: "module",
        choices: feature
          ? ["groupBooking"]
          : ["sales", "promotion", "invites", "all"],
      },
      {
        key: "audience",
        choices: [
          "events",
          "organizers",
          "platform",
          ...(t.options.module === "promotion" ? ["campaign"] : []),
        ],
      },
      ...(t.options.audience === "platform" ? [] : [{ key: "subject" }]),
      ...(feature ? [{ key: "percentage" }] : []),
      { key: "starts_at" },
      { key: "until" },
      { key: "message_ro" },
      { key: "message_en" },
      { key: "reason" },
    ];
  }
  const options =
    t.action === "limits"
      ? [
          "grace_seconds",
          "invitation_base",
          "invitation_percent",
          "refusal_limit",
          "wardrobe_percent",
        ]
      : t.action === "recipient"
        ? [
            "inbox",
            "email",
            "backup",
            "quiet_from",
            "quiet_to",
            "send_hour",
            "channel",
            "domain",
          ]
        : [];
  return [
    ...options.map((key) => ({
      key,
      choices:
        key === "channel"
          ? ["inbox", "email", "disabled"]
          : key === "domain"
            ? ["all", "operations", "finance"]
            : ["inbox", "email", "backup"].includes(key)
              ? ["true", "false"]
              : undefined,
    })),
    ...(t.action === "role"
      ? [{ key: "value", choices: roles }]
      : t.action === "snooze"
        ? [{ key: "until" }]
        : []),
    ...(t.action === "claim" ? [] : [{ key: "reason" }]),
  ];
}
export function links(r: Row, a: Access) {
  const out: { section: AdminSection; id?: string }[] = [];
  const link = (s?: string, id?: string) => {
    if (
      s &&
      adminSection(s) === s &&
      a.permissions.includes(s) &&
      !out.some((v) => v.section === s)
    )
      out.push({ section: s, id: idOK(id) ? id : undefined });
  };
  link(
    r.destination,
    ["refunds", "controls", "invoices", "errors"].includes(r.destination || "")
      ? undefined
      : r.target || r.id,
  );
  if (r.event) link("events", r.event);
  if (r.organizer) link("organizers", r.organizer);
  return out;
}
export function rowTitle(r: Row, ro: boolean) {
  if (r.kind === "incident")
    return label(
      (
        {
          delivery: "mailDelay",
          payment: "paymentGap",
          refund: "refundReview",
          invites: "massInvites",
          access: "refusalsAlert",
          storage: "storageAlert",
          promotion: "promotionAlert",
        } as Record<string, string>
      )[r.title] || r.title,
      ro,
    );
  return [
    "event",
    "order",
    "user",
    "member",
    "organizer",
    "campaign",
    "transfer",
  ].includes(r.kind)
    ? r.title
    : label(r.title, ro);
}
export function captions(r: Row, ro: boolean) {
  const values = [r.state, r.environment, r.severity, r.time]
    .filter(Boolean)
    .map((s) => formatValue("", s!, ro));
  if (r.owner || r.kind === "incident")
    values.push(r.owner?.slice(0, 8) || label("unassigned", ro));
  if (["order", "user", "member"].includes(r.kind))
    values.unshift(r.id.slice(0, 8));
  return values.join(" · ");
}
export function dataWarnings(d?: Dataset) {
  return d?.unavailable ?? [];
}
export function otpTimeout(a: Access) {
  return Math.max(
    0,
    Math.min(900000, Date.parse(a.expires || "") - Date.now()),
  );
}

export function impact(
  r: Schema["EventCancellationRequestResponse"],
  ro: boolean,
) {
  const values = [
    r.eventTitle,
    (r.orderCount ?? "—") + (ro ? " comenzi" : " orders"),
    (r.ticketCount ?? "—") + (ro ? " bilete" : " tickets"),
    r.customerTotalBani == null
      ? label("unknown", ro)
      : formatValue("totalBani", String(r.customerTotalBani), ro),
  ];
  if ((r.orderCount || 0) > 1)
    values.push(
      ro
        ? "Rambursările în masă cer doi aprobatori."
        : "Bulk refunds require two approvers.",
    );
  return values.join(" · ");
}
