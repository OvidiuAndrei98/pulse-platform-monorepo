import { escapeTicketHtml as escapeHtml, formatTicketDate, type PrintableTicket } from './design';
import { manualEntryCode } from './wallet';
import { accessHours } from '../events/accessSchedule';

// Shared A4 content for the browser renderer and the native print engine.
export function renderTicketPdfHtml(ticket: PrintableTicket, qrCode: string, t: (key: string) => string, language: string) {
  if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(qrCode)) throw new Error("INVALID_TICKET_QR_IMAGE");
    const ro=language.startsWith("ro");
    const locale = ro ? "ro-RO" : "en-GB";
    const manual=ticket.manualCode && manualEntryCode(ticket.manualCode);
    const code=manual ? [manual.slice(0,4),manual.slice(4,8),manual.slice(8)].join(" ") : ticket.id;
    const hours=accessHours(ticket,language);
    const formatMoney = (bani: number) => new Intl.NumberFormat(locale, { style: "currency", currency: "RON" }).format(bani / 100);
    const price = ticket.ticketPriceBani !== undefined ? formatMoney(ticket.ticketPriceBani) : ticket.priceRon === undefined
      ? "—"
      : `${new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(ticket.priceRon)} RON`;
    const date = formatTicketDate(ticket.startTime, t("date.unknown"));
    const fee = ticket.ticketingFeeBani === undefined ? "—" : formatMoney(ticket.ticketingFeeBani);
    const total = ticket.paidTotalBani === undefined ? "—" : formatMoney(ticket.paidTotalBani);
    const vat = ticket.vatAmountBani === undefined ? "" : formatMoney(ticket.vatAmountBani);
    const vatLabel = t("ticketPdf.includedVat") + (ticket.vatPercentage === undefined ? "" : ` (${new Intl.NumberFormat(locale).format(ticket.vatPercentage)}%)`);
  return `<!doctype html>
        <html lang="${escapeHtml(language)}">
          <head>
            <meta charset="utf-8" />
            <style>
              * { box-sizing: border-box; }
              html, body { margin: 0; width: 794px; height: 1123px; background: #eef0f2; color: #111111; }
              body { font-family: Arial, Helvetica, sans-serif; }
              .page { display: flex; flex-direction: column; width: 794px; min-height: 1123px; padding: 54px 58px 44px; background: #ffffff; }
              .top { display: flex; align-items: flex-start; justify-content: space-between; gap: 28px; padding-bottom: 28px; border-bottom: 2px solid #111111; }
              .brand { font-size: 24px; font-weight: 900; letter-spacing: 5px; }
              .brand-dot { color: #ff174f; }
              .eyebrow { color: #666666; }
              .document { text-align: right; }
              .document strong { display: block; font-size: 14px; letter-spacing: 2px; text-transform: uppercase; }
              .document span { display: block; margin-top: 7px; color: #6a6a6a; font: 12px/1.4 monospace; }
              .hero { padding: 34px 0 28px; }
              .eyebrow { font-size: 12px; font-weight: 800; letter-spacing: 2.4px; text-transform: uppercase; }
              h1 { max-width: 610px; margin: 10px 0 0; font-size: 40px; line-height: 1.08; letter-spacing: -1.2px; overflow-wrap: anywhere; }
              .ticket-type { margin-top: 16px; color: #333333; font-size: 16px; line-height: 1.5; overflow-wrap: anywhere; }
              .ticket { display: flex; border-top: 1px solid #cccccc; border-bottom: 1px solid #cccccc; }
              .details { min-width: 0; flex: 1; padding: 28px 28px 8px 0; }
              .details h2 { margin: 0 0 20px; font-size: 13px; letter-spacing: 1.8px; text-transform: uppercase; }
              .field { padding: 0 0 20px; margin: 0 0 20px; border-bottom: 1px solid #dddddd; }
              .field:last-of-type { margin-bottom: 0; }
              .label { color: #777777; font-size: 10px; font-weight: 800; letter-spacing: 1.4px; text-transform: uppercase; }
              .value { margin-top: 7px; font-size: 17px; font-weight: 700; line-height: 1.35; overflow-wrap: anywhere; }
              .qr { display: flex; flex: 0 0 270px; flex-direction: column; align-items: center; justify-content: center; padding: 20px 12px; border-left: 1px dashed #bcbcbc; background: #ffffff; text-align: center; }
              .qr img { display: block; width: 224px; height: 224px; }
              .qr-label { margin-top: 15px; color: #777777; font-size: 9px; font-weight: 800; letter-spacing: 1.4px; text-transform: uppercase; }
              .qr-code { max-width: 238px; margin-top: 6px; color: #333333; font: 10px/1.45 monospace; overflow-wrap: anywhere; word-break: break-all; }
              .entry-code { font-size: 19px; letter-spacing: 1px; font-weight: 700; }
              .payment { margin-top: 30px; width: 100%; border-collapse: collapse; font-size: 14px; }
              .payment td { padding: 10px 0; vertical-align: top; }
              .payment td:last-child { text-align: right; padding-left: 24px; font-weight: 600; white-space: nowrap; }
              .payment .vat { color: #666666; font-size: 12px; }
              .payment .total td { border-top: 1px solid #111111; padding-top: 16px; font-size: 19px; font-weight: 800; }
              .entry-note { margin: 28px 0 40px; color: #666666; font-size: 12px; line-height: 1.6; }
              .footer { margin-top: auto; padding-top: 15px; border-top: 1px solid #dddddd; color: #777777; font-size: 10px; }
            </style>
          </head>
          <body>
            <main class="page" data-ticket-pdf="true">
              <header class="top">
                <div class="brand">SPOTTR<span class="brand-dot">.</span></div>
                <div class="document">
                  <strong>${escapeHtml(t("ticketPdf.accessTicket"))}</strong>
                  <span>${escapeHtml(ticket.id)}</span>
                </div>
              </header>
              <section class="hero">
                <div class="eyebrow">${escapeHtml(t("ticketPdf.admitOne"))}</div>
                <h1>${escapeHtml(ticket.eventTitle)}</h1>
                <div class="ticket-type">${escapeHtml(t("ticketPdf.ticketType"))}: <strong>${escapeHtml(ticket.ticketTypeName)}</strong></div>
              </section>
              <section class="ticket">
                <div class="details">
                  <h2>${escapeHtml(t("ticketPdf.eventDetails"))}</h2>
                  <div class="field"><div class="label">${escapeHtml(t("ticketPdf.dateAndTime"))}</div><div class="value">${escapeHtml(date)}</div></div>
                  ${hours ? `<div class="field"><div class="label">${ro ? "Program de acces" : "Entry hours"}</div><div class="value">${escapeHtml(hours)}</div></div>` : ""}
                  <div class="field"><div class="label">${escapeHtml(t("ticketPdf.location"))}</div><div class="value">${escapeHtml(ticket.locationName)}</div></div>
                </div>
                <div class="qr">
                  <img src="${qrCode}" alt="${escapeHtml(t("ticketPdf.ticketQr"))}" />
                  <div class="qr-label">${escapeHtml(manual ? t("ticketPdf.ticketCode") : ro ? "Referință bilet" : "Ticket reference")}</div>
                  <div class="qr-code${manual?" entry-code":""}">${escapeHtml(code)}</div>
                </div>
              </section>
              <table class="payment">
                <tr><td>${escapeHtml(t("ticketPdf.ticketValue"))}</td><td>${escapeHtml(price)}</td></tr>
                <tr><td>${escapeHtml(t("ticketPdf.ticketingFee"))}</td><td>${escapeHtml(fee)}</td></tr>
                ${vat ? `<tr class="vat"><td>${escapeHtml(vatLabel)}</td><td>${escapeHtml(vat)}</td></tr>` : ""}
                <tr class="total"><td>${escapeHtml(t("ticketPdf.totalPaid"))}</td><td>${escapeHtml(total)}</td></tr>
              </table>
              <p class="entry-note">${escapeHtml(t("ticketPdf.validationHint"))}</p>
              <footer class="footer">spottr.ro</footer>
            </main>
          </body>
        </html>`;
}
