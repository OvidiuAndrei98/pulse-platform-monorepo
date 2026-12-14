import React, { useState, type ReactNode } from "react";
import { guestPage } from "@packages/app-core/studio/guestLists";
import { GuestPager as Pager } from "./GuestTable";

export function PagedRows<T>({ rows, id, name, children }: {
  rows: readonly T[]; id: string; name: string; children: (row: T) => ReactNode;
}) {
  const [index, setIndex] = useState(0);
  const page = guestPage(rows, index);
  return <>
    {page.items.map(children)}
    <Pager page={page} name={name} id={id} onChange={setIndex} />
  </>;
}
