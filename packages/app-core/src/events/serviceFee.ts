export const SERVICE_FEE_PERCENT = 5.5;
export const SERVICE_FEE_PER_ORDER_RON = 1.5;

export type EventCommission = { commissionRateBps?: number; commissionPerTicketBani?: number; commissionPerOrderBani?: number };
export function calculateServiceFeeRon(
  ticketSubtotalRon: number,
  ticketCount: number,
  commission: EventCommission = {},
) {
  if (ticketSubtotalRon <= 0 || ticketCount <= 0) return 0;

  const rateBps = commission.commissionRateBps ?? SERVICE_FEE_PERCENT * 100;
  const fixedBani = commission.commissionPerOrderBani ??
    (commission.commissionPerTicketBani == null ? SERVICE_FEE_PER_ORDER_RON * 100 : ticketCount * commission.commissionPerTicketBani);
  const subtotalBani = Math.round(ticketSubtotalRon * 100);
  return (Math.ceil(subtotalBani * rateBps / 10000) + fixedBani) / 100;
}

export function formatRon(value: number) {
  return `${value.toLocaleString("ro-RO", {
    minimumFractionDigits: value % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })} RON`;
}
