"use client";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTranslation } from "react-i18next";
import {
  Bell,
  Search,
  Activity,
  Menu,
  ShieldCheck,
  ArrowUpRight,
  UserRound,
  LogOut,
  KeyRound,
} from "lucide-react";
import { useDataProvider } from "@/core/DataProviderContext";
import {
  adminHref,
  adminLabel,
  adminSection,
  groups,
  tabs,
  type AdminSection,
} from "@packages/app-core/admin/navigation";
import {
  accessData,
  label,
  needsTestSetup,
  otpTimeout,
  type Access,
} from "@packages/app-core/admin/console";
import { api, Session, type Lists } from "./session";
import "./admin.css";
export default function AdminLayout({ children }: { children: ReactNode }) {
  const { user, isAdmin, loading } = useDataProvider(),
    { i18n } = useTranslation(),
    ro = i18n.language.startsWith("ro");
  if (loading)
    return (
      <main className="app-page-spacing" role="status">
        {label("loading", ro)}
      </main>
    );
  if (!isAdmin || !user)
    return (
      <main className="app-page-spacing space-y-4">
        <h1>
          {ro
            ? "Acces rezervat administratorilor"
            : "Administrator access required"}
        </h1>
        <Link href="/">{ro ? "Înapoi la evenimente" : "Back to events"}</Link>
      </main>
    );
  return (
    <Shell key={user.properties.id} user={user.properties.id} ro={ro}>
      {children}
    </Shell>
  );
}
function Shell({
  user,
  ro,
  children,
}: {
  user: string;
  ro: boolean;
  children: ReactNode;
}) {
  const router = useRouter(),
    path = usePathname(),
    section = adminSection(path.split("/")[2]),
    t = (s: string) => label(s, ro),
    { logout } = useDataProvider();
  const [access, set] = useState<Access>(),
    [error, fail] = useState(""),
    [busy, wait] = useState(false),
    [code, enter] = useState("");
  const [lists] = useState<Lists>(() => new Map());
  const pending = useRef<AbortController | null>(null);
  const check = useCallback(async (code = "") => {
    if (pending.current) return;
    const ctrl = (pending.current = new AbortController()),
      timer = setTimeout(() => ctrl.abort(), 12000);
    fail("");
    wait(true);
    enter("");
    try {
      const a = accessData(await api("access", { code }, ctrl.signal));
      if (pending.current === ctrl) {
        set(a);
        if (code && a.state === "mfa") fail("badCode");
      }
    } catch {
      if (pending.current === ctrl) {
        set(undefined);
        fail("failed");
      }
    } finally {
      clearTimeout(timer);
      if (pending.current === ctrl) {
        pending.current = null;
        wait(false);
      }
    }
  }, []);
  useEffect(() => {
    void check();
    return () => {
      pending.current?.abort();
      pending.current = null;
    };
  }, [check]);
  const verified = access?.state === "verified";
  useEffect(() => {
    if (!verified) lists.clear();
  }, [verified, lists]);
  useEffect(() => {
    if (!verified || !access) return;
    function shortcut(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        router.push("/admin/search");
      }
    }
    const recheck = () => {
      if (document.visibilityState === "visible") void check();
    };
    const timer = setTimeout(() => {
      if (access.stagingSession) {
        set(undefined);
        void check();
      } else {
        set({ ...access, state: "mfa" });
      }
    }, otpTimeout(access));
    document.addEventListener("keydown", shortcut);
    document.addEventListener("visibilitychange", recheck);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("keydown", shortcut);
      document.removeEventListener("visibilitychange", recheck);
    };
  }, [access, verified, router, check]);
  useEffect(() => {
    document.title = t(section) + " · Spottr Admin";
    if (verified) {
      document
        .querySelector<HTMLElement>("#admin-content")
        ?.focus({ preventScroll: true });
      document.querySelector("details[data-profile]")?.removeAttribute("open");
    }
  }, [section, path, verified, ro]);
  const brand = (
    <Link className="ops-brand" href="/admin">
      <ShieldCheck aria-hidden size={21} /> SPOTTR <small>Admin</small>
    </Link>
  );
  const setup = needsTestSetup(access);
  if (!verified || !access)
    return (
      <main className="ops ops-auth">
        {brand}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void check(code);
          }}
        >
          <h1 role={!access && error ? "alert" : undefined}>
            {t(setup ? "testSetup" : access?.state || error || "loading")}
          </h1>
          {setup && (
            <div>
              <small>{t("ownAccountId")}</small>
              <p style={{ userSelect: "all", overflowWrap: "anywhere" }}>{user}</p>
            </div>
          )}
          {access?.state === "mfa" && (
            <input
              autoComplete="one-time-code"
              inputMode="numeric"
              pattern="[0-9]{6}"
              required
              maxLength={6}
              aria-label={t("mfa")}
              placeholder="000000"
              value={code}
              onChange={(e) => enter(e.target.value)}
            />
          )}
          {access && error && <p role="alert">{t(error)}</p>}
          <button disabled={busy} className="ops-primary">
            {t(
              busy
                ? "loading"
                : access?.state === "mfa"
                  ? "confirm"
                  : "recheck",
            )}
          </button>
          <Link href="/">{t("back")}</Link>
          <button type="button" onClick={logout}>
            {t("logout")}
          </button>
        </form>
      </main>
    );
  const can = (s: string) => s === "more" || access.permissions.includes(s);
  const menu = (
    <nav aria-label={ro ? "Secțiuni administrare" : "Administration sections"}>
      {groups.map(
        (g) =>
          g.items.some(can) && (
            <section key={g.title[0]}>
              <h2>{g.title[ro ? 0 : 1]}</h2>
              {g.items.filter(can).map((s) => (
                <Link
                  aria-current={section === s ? "page" : undefined}
                  href={adminHref(s)}
                  key={s}
                >
                  {adminLabel(s, ro)}
                </Link>
              ))}
            </section>
          ),
      )}
    </nav>
  );
  const studio = (
    <>{access.permissions.includes("venueVerifications")&&<Link href="/clubs">{ro?"Cluburi":"Clubs"} <ArrowUpRight size={16}/></Link>}
    <Link
      href="/studio"
      replace
      prefetch={false}
      data-testid="admin-organizer-account"
    >
      SPOTTR Studio <ArrowUpRight size={16} />
    </Link></>
  );
  return (
    <Session.Provider value={{ user, ro, access, section, lists }}>
      <div className="ops">
        <a href="#admin-content" className="ops-skip">
          {ro ? "Sari la conținut" : "Skip to content"}
        </a>
        <aside>
          {brand}
          {menu}
          {studio}
        </aside>
        <div className="ops-body">
          <header className="ops-bar">
            <strong>{t(section)}</strong>
            <span className="ops-env" data-live={access.environment === "live"}>
              {t(access.environment)}
            </span>
            <Link href="/admin/search" className="ops-search">
              <Search size={16} />
              {t("lookup")}
              <kbd>Ctrl K</kbd>
            </Link>
            <Link
              className="ops-bell"
              href="/admin/alerts"
              aria-label={t("alerts")}
            >
              <Bell size={19} />
            </Link>
            <details data-profile>
              <summary aria-label={t("profile")}>
                <UserRound size={19} />
              </summary>
              <div>
                <small>{t(access.role)}</small>
                {!access.stagingSession && (
                  <button onClick={() => set({ ...access, state: "mfa" })}>
                    <KeyRound size={16} />
                    {t("reauth")}
                  </button>
                )}
                <Link href="/">
                  {ro ? "Deschide platforma" : "Open platform"}
                </Link>
                <button onClick={logout}>
                  <LogOut size={16} />
                  {t("logout")}
                </button>
              </div>
            </details>
          </header>
          <main id="admin-content" tabIndex={-1}>
            {!can(section) ? (
              <p role="alert">{t("denied")}</p>
            ) : section === "more" ? (
              <>
                {menu}
                {studio}
              </>
            ) : (
              children
            )}
          </main>
        </div>
        <nav className="ops-tabs">
          {tabs.map((s, i) => {
            const Icon = [Activity, Bell, Search, Menu][i]!;
            return (
              <Link
                key={s}
                aria-current={
                  (tabs.includes(section) ? section : "more") === s
                    ? "page"
                    : undefined
                }
                href={adminHref(s)}
              >
                <Icon size={20} />
                {t(s)}
              </Link>
            );
          })}
        </nav>
      </div>
    </Session.Provider>
  );
}
