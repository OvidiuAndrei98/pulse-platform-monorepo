"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiClient } from "@packages/api-client/client";
import { walletStatus } from "@packages/app-core/tickets/wallet";
import { apiRoot } from "@/core/apiRoot";
import { nativePlatform } from "@/lib/native/platform";
import { getAccessTokenSync } from "@/lib/native/sessionStorage";
import type { UserTicket } from "./useWallet";
import { walletDestination, walletProvider } from "./walletProvider";
import s from "./ticketPass.module.css";

export function WalletAction({ ticket }: { ticket: UserTicket }) {
  const { i18n } = useTranslation();
  const ro = i18n.language.startsWith("ro");
  const appleBadge = ro ? process.env.NEXT_PUBLIC_APPLE_WALLET_BADGE_RO : process.env.NEXT_PUBLIC_APPLE_WALLET_BADGE_EN;
  const [agent, identify] = useState("");
  const [busy, lock] = useState(false);
  const [error, fail] = useState(false);
  const operation = useRef<AbortController | null>(null);
  const providers = ticket.walletProviders || [];
  const provider = walletProvider(providers, nativePlatform(), agent, appleBadge);
  useEffect(() => { identify(navigator.userAgent); }, []);
  useEffect(() => {
    lock(false);
    fail(false);
    return () => {
      operation.current?.abort();
      operation.current = null;
    };
  }, [ticket.id, ticket.validationHash, ticket.isValidated, ticket.admissionBlocked, provider]);
  if (!agent || !providers.length || walletStatus(ticket, Date.now()) !== "active") return null;
  if (!provider) {
    if (!/Android|iPhone|iPad|iPod/.test(agent)) return <p className={s.walletHint}>
      {ro ? "Pentru Wallet, deschide Biletele mele pe telefon." : "To add to Wallet, open My tickets on your phone."}
    </p>;
    return null;
  }
  const apple = provider === "apple";
  const label = (ro ? "Adaugă în " : "Add to ") + (apple ? "Apple Wallet" : "Google Wallet");
  async function save() {
    const token = getAccessTokenSync();
    if (operation.current || !provider || !token) return;
    const controller = new AbortController();
    operation.current = controller;
    const timeout = setTimeout(() => controller.abort(), 12000);
    lock(true);
    fail(false);
    try {
      const result = await ApiClient.instance.get("/tickets/{id}/wallet", {
        cache: "no-store", signal: controller.signal, params: { path: { id: ticket.id }, query: { provider } },
      });
      const url = walletDestination(provider, result.url, apiRoot);
      if (controller.signal.aborted || token !== getAccessTokenSync() || walletStatus(ticket, Date.now()) !== "active") return;
      if (nativePlatform() !== "web") {
        const { Browser } = await import("@capacitor/browser");
        if (!controller.signal.aborted && token === getAccessTokenSync()) await Browser.open({ url });
      } else {
        const link = document.createElement("a");
        link.href = url;
        link.rel = "noreferrer";
        link.referrerPolicy = "no-referrer";
        link.click();
      }
    } catch {
      if (operation.current === controller) fail(true);
    } finally {
      clearTimeout(timeout);
      if (operation.current === controller) {
        operation.current = null;
        lock(false);
      }
    }
  }
  return <div className={s.wallet}>
    <button type="button" className={s.walletBadge} data-testid={"wallet-" + provider} disabled={busy} aria-busy={busy}
      onClick={save}><img src={apple ? appleBadge : "/google-wallet-" + (ro ? "ro" : "enGB") + ".svg"} alt={label} /></button>
    {error && <p role="alert">{ro ? "Wallet nu este disponibil. Folosește biletul Spottr." : "Wallet unavailable. Use your Spottr ticket."}</p>}
  </div>;
}
