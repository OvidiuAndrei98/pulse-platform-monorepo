import { ticketStatus, type UserTicket } from "../data/tickets";
import { walletGroups, walletMonths } from "@packages/app-core/tickets/wallet";

export type ProfileTicketTab = "active" | "history";
export type TicketGroup = { eventId: string; tickets: UserTicket[] };

/** Pick once on opening. A later admission update must not switch the QR. */
export function initialGroupTicket(tickets: readonly UserTicket[], initialId: string, preferUnused = true, now = Date.now()) {
  const selected = tickets.find(ticket => ticket.id === initialId) ?? tickets[0];
  if (!selected || !preferUnused) return selected?.id ?? initialId;
  return tickets.find(ticket => ticket.eventId === selected.eventId && ticketStatus(ticket, now) === 'active')?.id ?? selected.id;
}

/** Keep every admission in its event, without mutating the cached API/offline data. */
export function profileTicketGroups(
  tickets: readonly UserTicket[],
  tab: ProfileTicketTab,
  now: number,
): TicketGroup[] {
  return walletGroups(tickets, tab, now);
}

/** Calendar grouping is in the event timezone, never the device's timezone. */
export const historyMonths = walletMonths<UserTicket>;

export function ticketTypeSummary(tickets: readonly UserTicket[]) {
  const types = new Map<string, number>();
  for (const ticket of tickets) types.set(ticket.ticketTypeName, (types.get(ticket.ticketTypeName) ?? 0) + 1);
  return [...types].map(([name, count]) => `${count} × ${name}`).join(' · ');
}
