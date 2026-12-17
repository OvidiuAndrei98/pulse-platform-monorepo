type Ticket = { id?: string; ticketsSold?: number };

// The per-tier count is occupied inventory, including active checkout holds.
// The event-level sold count intentionally excludes those holds.
export function stockFloor(ticket: Ticket) {
  return Math.max(1, ticket.ticketsSold ?? 0);
}

export function canRemoveTicket(ticket: Ticket, revision?: string) {
  return !ticket.id || (!!revision && ticket.ticketsSold === 0);
}

export function inventoryErrorKey(code: unknown) {
  switch (code) {
    case "TICKET_ACCESS_LOCKED":
      return "studioFlow.editor.protectedAccess";
    case "INVALID_TICKET_SESSIONS":
      return "studioFlow.editor.selectSession";
    case "INVALID_EVENT_PROGRAM":
      return "studioFlow.editor.invalidProgram";
    case "TICKET_STOCK_CHANGED":
      return "ticketForm.stockChanged";
    case "TICKET_CONFIGURATION_CHANGED":
      return "ticketForm.configurationChanged";
    case "TICKET_TYPE_IN_USE":
      return "ticketForm.typeInUse";
    case "TICKET_EXTERNAL_LOCKED":
      return "ticketForm.externalHistory";
    default:
      return undefined;
  }
}
