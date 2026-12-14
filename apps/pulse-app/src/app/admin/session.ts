"use client";
import { createContext } from "react";
import type {
  Access,
  Transport,
  Filter,
} from "@packages/app-core/admin/console";
import type { AdminSection } from "@packages/app-core/admin/navigation";
import { apiRoot } from "@/core/apiRoot";
import { getAccessTokenSync } from "@/lib/native/sessionStorage";
export const api: Transport = async (op, body, signal) => {
  const token = getAccessTokenSync();
  if (!token) throw Error();
  const res = await fetch(apiRoot + "/admin/" + op, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    cache: "no-store",
    body: JSON.stringify(body),
    signal,
  });
  if (token !== getAccessTokenSync() || !res.ok)
    throw Object.assign(Error(), { status: res.status });
  return res.json();
};
export type Lists = Map<string, { filter: Filter; y: number }>;
export const Session = createContext<{
  lists: Lists;
  access: Access;
  user: string;
  ro: boolean;
  section: AdminSection;
} | null>(null);
