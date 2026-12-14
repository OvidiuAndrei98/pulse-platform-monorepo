import type { Collection } from "@packages/app-core/studio/documents";

export const stripeGuidePath = "/studio/finance/stripe-connect";

const financialPaths = {
  "/dashboard/finance": "finance",
  "/dashboard/invoicing": "invoicing",
  "/dashboard/purchases": "purchases",
  "/dashboard/promotions": "promotions",
  "/studio/finance": "finance",
  [stripeGuidePath]: "finance",
  "/studio/invoicing": "invoicing",
  "/studio/purchases": "purchases",
} as const;

export function studioFinancialSection(path: string) {
  return Object.hasOwn(financialPaths, path) ? financialPaths[path as keyof typeof financialPaths] : undefined;
}

export function studioAccountLink(page: "profile" | "promotions" | "finance" | "invoicing" | "purchases") {
  return "/studio/" + page;
}

export function studioInvoicesLink(collection?: Collection) {
  return studioAccountLink("finance") + "?view=invoices" + (collection ? "&collection=" + collection : "");
}
