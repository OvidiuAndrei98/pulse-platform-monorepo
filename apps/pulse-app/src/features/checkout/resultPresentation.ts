import { createCheckoutPresentationStore } from '@packages/app-core/checkout/presentation';

export const resultPresentation = createCheckoutPresentationStore({
  getItem: async key => localStorage.getItem(key),
  setItem: async (key, value) => { localStorage.setItem(key, value); },
}, process.env.NEXT_PUBLIC_API_URL ?? 'spottr-web');
