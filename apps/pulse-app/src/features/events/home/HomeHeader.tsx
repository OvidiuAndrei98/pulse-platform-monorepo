import { SearchPopover } from "@/components/SearchPopover";
import { NotificationsPopover } from "@/components/NotificationsPopover";
import Image from "next/image";
import type { Event, User } from "@/core/DataProvider";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

const guestNames = [
  "Party Crasher",
  "Night Owl",
  "Anonymous Raver",
  "Creature of the Night",
];

export function HomeHeader({ user, loading, events, context }: { user?: User; loading: boolean; events?: Event[]; context: ReactNode }) {
  const { t } = useTranslation();
  const guestName = guestNames[new Date().getDate() % guestNames.length];
  return (
    <div className="app-page-gutter mx-auto max-w-7xl pt-[max(1.5rem,var(--native-safe-top))] md:pt-8">
      <div className="relative z-40 flex items-center justify-between gap-4 mb-2 md:mb-4">
        <div className="flex items-center gap-2">
          <Image
            src="/spottr-logo.svg"
            alt={t("common.logoAlt")}
            width={40}
            height={40}
            className="h-8 w-8 md:hidden"
          />
          <Image
            src="/spottr-logo-desktop.svg"
            alt={t("common.logoAlt")}
            width={1902}
            height={318}
            className="hidden h-8 w-auto md:block"
          />
        </div>
        <div className="flex items-center gap-2">
          {user && <NotificationsPopover />}
          <SearchPopover events={events} />
        </div>
      </div>

      <div className="relative z-30 flex items-end justify-between gap-4">
        <div>
          <p className="min-h-7 text-xl font-semibold leading-7 md:text-2xl md:leading-8">
            {loading ? (
              <span
                className="inline-flex items-center gap-2"
                aria-label={t("common.loading")}
              >
                {t("common.loading")}
                <span className="h-5 w-36 animate-pulse rounded-full bg-white/[0.08] md:h-6" />
              </span>
            ) : (
              t("home.hello", {
                name: user?.properties.username || guestName,
              })
            )}
          </p>
          <div className="mt-1 text-sm text-primary md:text-base">
            {context}
          </div>
        </div>
      </div>
    </div>
  );
}
