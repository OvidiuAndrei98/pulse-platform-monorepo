"use client";

import {TicketOptions,GroupPromoNotice} from "../TicketOptions";
import { type ReactNode } from "react";

import {hasGroups} from "@packages/app-core/checkout/offers";
import { PromoCodeField } from "@/features/events/PromoCodeField";
import { formatRon } from "@packages/app-core/events/serviceFee";


import type { TicketCheckoutDrawerModel } from "../useTicketCheckout";
import { StepCard } from "./primitives";

export function CheckoutTicketsStep({model, prices}: {model: Pick<TicketCheckoutDrawerModel, "busy" | "selectionLocked" | "changeStep" | "furthestStep" | "onQuantitiesChange" | "promo" | "quantities" | "selectedTickets" | "step" | "t" | "ticketSummary">; prices: ReactNode}) {
 const { busy, changeStep, furthestStep, onQuantitiesChange, promo, quantities, selectedTickets, step, t, ticketSummary }=model;

 return (<StepCard
            number={1}
            title={t("checkout.tickets")}
            hint={t("checkout.ticketStepHint")}
            active={step === "tickets"}
            completed={furthestStep > 0}
            summary={ticketSummary}
            onEdit={() => changeStep("tickets")}
            disabled={busy||model.selectionLocked}
          >
            <div className="divide-y divide-white/10">
              {selectedTickets.map((ticket) => {

                return (
                <div key={ticket.id} className="first:pt-0">
                  <p className="break-words text-lg font-bold text-primary">
                    {ticket.name}
                  </p>
                  <p className="mt-1 text-base font-semibold text-primary">
                    {ticket.groupOffer?.individualSales!==false&&formatRon(ticket.priceRon)}
                  </p>
                  {ticket.description && (
                    <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-white/50">
                      {ticket.description}
                    </p>
                  )}
                  <div className="mt-4 space-y-3"><TicketOptions prefix="checkout" ticket={ticket} tickets={selectedTickets} quantities={quantities} disabled={busy||model.selectionLocked} nowMs={Date.now()} onChange={update=>onQuantitiesChange(update(quantities))}/></div>
                </div>
                );
              })}
            </div>
            <div className="mt-4 border-t border-white/10 pt-4">
              {" "}
              {hasGroups(quantities)?<GroupPromoNotice/>:<PromoCodeField
                code={promo.code}
                applied={promo.applied}
                error={promo.error}
                isValidating={promo.isValidating}
                onChange={promo.setCode}
                onApply={() => void promo.apply()}
                onClear={promo.clear}
              />}
            </div>
            {prices}
          </StepCard>);
}
