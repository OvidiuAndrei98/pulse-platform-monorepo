"use client";

import Link from "next/link";
import { useState } from "react";
import { UserMinus, Check, Search, X, Loader2 } from "lucide-react";
import { RequestError } from "@/components/ui/RequestFeedback";
import { useTranslation } from "react-i18next";
import type { PublicProfile } from "@/core/DataProvider";
import {
  Drawer,
  DrawerContent,
  DrawerTitle,
  DrawerDescription,
  DrawerHandleOverlay,
} from "@/components/ui/drawer";
import { routeForPlatform } from "@/lib/native/navigation";
import { SocialAvatar } from "./SocialAvatar";
import {ActionButton as UIActionButton} from '@/components/ui/ActionButton';
import {Input as UIInput} from '@/components/ui/Field';

export function FriendsSheet({
  open,
  onOpenChange,
  friends,
  loading,
  requests,
  requestsLoading,
  respondingId,
  onRespond,
  onRemove,
  error, onRetry, requestsError, onRetryRequests,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  friends: readonly PublicProfile[];
  loading: boolean;
  requests: readonly PublicProfile[];
  requestsLoading: boolean;
  respondingId: string | null;
  onRespond: (request: PublicProfile, status: "accepted" | "declined") => Promise<void>;
  onRemove: (id: string) => Promise<void>;
  error?: boolean;
  onRetry: () => void;
  requestsError?: boolean;
  onRetryRequests: () => void;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [confirming, setConfirming] = useState<string>();
  const matches = friends.filter((friend) =>
    friend.username
      .toLocaleLowerCase()
      .includes(query.trim().toLocaleLowerCase()),
  );
  const profile = (friend: PublicProfile) => (
    <Link
      href={routeForPlatform(`/users/${friend.id}`)}
      onClick={() => onOpenChange(false)}
      className="flex min-w-0 flex-1 items-center gap-3"
    >
      <SocialAvatar profile={friend} size="h-11 w-11" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold">
          {friend.username}
        </span>
        {friend.bio && (
          <span className="mt-1 block truncate text-xs text-[#a1a1aa]">
            {friend.bio}
          </span>
        )}
      </span>
    </Link>
  );
  return (
    <Drawer
      open={open}
      onOpenChange={value => {
        if (!value) {
          setConfirming(undefined);
          setQuery("");
        }
        onOpenChange(value);
      }}
      shouldScaleBackground={false}
      fixed
      closeThreshold={0.35}
      repositionInputs={false}
    >
      <DrawerContent data-testid="friends-sheet" data-friends-sheet sideInset showHandle={false} lockDocument={false} className="mx-auto h-[90svh] max-w-xl rounded-t-4xl border-none p-0 touch-none">
        <DrawerHandleOverlay />
        <header data-drawer-keyboard-header className="shrink-0 px-5 pb-5 pt-9 text-left">
          <div>
            <DrawerTitle className="text-2xl! font-bold! tracking-[-0.035em] text-white">
              {t("friends.title")}
            </DrawerTitle>
            <DrawerDescription className="mt-2 text-xs text-white/55">
              {loading ? t("common.loading") : error ? "—" : t("friends.count", { count: friends.length })}
            </DrawerDescription>
          </div>
        </header>
        <label data-vaul-no-drag className="ui-input-shell mx-5 mb-4 flex shrink-0 items-center gap-3 rounded-2xl bg-[#161616] px-4">
          <Search className="h-4 w-4 shrink-0 text-white/40" aria-hidden="true" />
          <UIInput type="search" data-testid="friends-sheet-search" value={query}
            onChange={(event) => { setConfirming(undefined); setQuery(event.target.value); }}
            placeholder={t("friends.searchPlaceholder")} aria-label={t("friends.searchPlaceholder")}
            className="h-12 min-w-0 flex-1 bg-transparent text-base" bare />
        </label>
        <div
          data-drawer-keyboard-scroll
          className="min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain px-5 pb-7"
        >
          {requestsLoading ? (
            <div className="mb-5 h-14 animate-pulse rounded-xl bg-white/5" />
          ) : requestsError ? <RequestError onRetry={onRetryRequests} className="mb-5" /> : (
            requests.length > 0 && (
              <section className="mb-6">
                <h3 className="mb-2 text-xs font-medium text-[#a1a1aa]">
                  {t("feed.friendRequests")}
                </h3>
                {requests.map((request) => (
                  <div
                    key={request.id}
                    className="mb-2 flex items-center gap-2 rounded-2xl bg-[#19191c] p-3"
                  >
                    {profile(request)}
                    <UIActionButton
                      type="button"
                      disabled={Boolean(respondingId)}
                      aria-busy={respondingId === request.id}
                      onClick={() => void onRespond(request, "accepted")}
                      aria-label={t("feed.acceptRequest", {
                        name: request.username,
                      })}
                      className="grid h-11 w-11 shrink-0 place-items-center disabled:opacity-40"
                    >
                      {respondingId === request.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                    </UIActionButton>
                    <button
                      type="button"
                      disabled={Boolean(respondingId)}
                      aria-busy={respondingId === request.id}
                      onClick={() => void onRespond(request, "declined")}
                      aria-label={t("feed.declineRequest", {
                        name: request.username,
                      })}
                      className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white/5 disabled:opacity-40"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </section>
            )
          )}
          {loading ? (
            <div className="h-28 animate-pulse rounded-xl bg-white/5" />
          ) : error ? <RequestError onRetry={onRetry} /> : matches.length ? (
            matches.map((friend) => (
              <div key={friend.id}>
                <div className="flex min-h-[68px] items-center gap-3 py-3">
                  {profile(friend)}
                  <button
                    type="button" className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white/5 text-[#a1a1aa]"
                    data-testid={"friend-remove-" + friend.id} aria-expanded={confirming === friend.id}
                    aria-label={t("friends.remove", {name: friend.username})} disabled={!!respondingId}
                    onClick={() => setConfirming(confirming === friend.id ? undefined : friend.id)}>
                    <UserMinus aria-hidden="true" size={17} />
                  </button>
                </div>
                {confirming === friend.id && (
                  <div className="mb-2 rounded-2xl bg-[#19191c] p-3.5 text-sm font-semibold">
                    <p className="wrap-anywhere" aria-live="polite">{t("friends.confirmRemoval", {name: friend.username})}</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button type="button" data-testid="friend-remove-cancel" disabled={!!respondingId}
                        onClick={() => setConfirming(undefined)} className="min-h-11 grow rounded-full bg-white/5 px-3">{t("common.cancel")}</button>
                      <button type="button" data-testid="friend-remove-confirm" disabled={!!respondingId}
                        className="min-h-11 grow rounded-full bg-white/5 px-3 text-[#ff718c]"
                        onClick={async () => {await onRemove(friend.id); setConfirming(undefined);}}>
                        {respondingId === friend.id ? <Loader2 className="mx-auto size-4 animate-spin"/> : t("friends.confirmAction")}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))
          ) : (
            <p className="py-8 text-center text-sm leading-6 text-[#a1a1aa]">
              {t(friends.length ? "friends.noMatch" : "friends.emptyHint")}
            </p>
          )}
        </div>
      </DrawerContent>
    </Drawer>
  );
}
