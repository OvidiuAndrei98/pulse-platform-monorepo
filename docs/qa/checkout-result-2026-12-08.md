# Checkout: recuperare și sheet unic de rezultat — 8 decembrie 2026

## Scopul final

La cererea ulterioară a utilizatorului, redesignul și compactarea checkoutului au fost retrase. Cele trei etape, formularul, sumarul și selectorii de bilete au conținutul și aspectul anterior. Au rămas repararea recuperării, sheetul unic de rezultat și corecția conturului butonului Stripe. Modificările preexistente din navbar nu fac parte din intervenție.

## Cauza confirmată

`PurchaseSuccessSheet.finish()` elimina recuperarea din SecureStore numai la dismiss/acțiunea utilizatorului. Succesul deja afișat lăsa comanda în storage dacă procesul era închis cu sheetul deschis. La pornirea următoare, `PaymentRecovery` restaura referința, reconcilia comanda deja finalizată, publica din nou `purchaseCompletion` și naviga la eveniment. Deduplicarea prin `announced` și store-ul rezultatului exista numai în memorie.

Testul nou de regresie a eșuat înainte de corecție exact la verificarea că recuperarea trebuie consumată fără dismiss. Separat, un test a demonstrat că snapshotul hidratat inițial nu includea comenzile persistate ulterior în aceeași instanță. Hidratarea păstrează acum deduplicarea citirii inițiale, iar citirile ulterioare includ referințele actuale.

## Comportamentul implementat

- Marcajele `seen` / `deferred` sunt metadate durabile separate de plata propriu-zisă, izolate după mediu, cont și comandă. Sesiunea hosted are un alias pentru verificarea returnului înainte de apelul API. Nu se persistă tokenuri sau date de facturare în aceste marcaje; capabilitățile native rămân în SecureStore.
- Succesul este consumat după commitul conținutului final, cu aplicația activă, evenimentul focalizat și sheetul ajuns la poziția vizibilă. Nu așteaptă dismiss, CTA sau animația bifei. După scrierea marcajului se curăță recuperarea terminală.
- Un succes ascuns sau o comandă fără biletele proprii accesibile nu este consumat. Același sheet afișează verificarea, pregătirea și succesul. Hapticul apare o singură dată la succesul vizibil.
- Închiderea verificării persistă amânarea de la începutul animației de închidere. Reconcilierea aceleiași comenzi poate continua fără un nou modal. Închiderea nu anulează plata.
- Returnurile vechi sunt filtrate înaintea prezentării. Ruta nativă de return este transparentă, fără animație laterală, și delegă rezultatul către eveniment. Checkoutul rămâne blocat până la predarea rezultatului, fără reactivarea temporară a plății.
- Recuperările legacy fără dovadă nouă de prezentare sunt reconciliate discret și curățate numai după răspuns terminal. Necunoscut/offline nu autorizează o nouă plată. Contul și identitatea comenzii rămân verificate.
- În Next.js rezultatul folosește un singur dialog de tip sheet, cu acces la biletul exact sau la colecția comenzii prin componentele existente.
- Stripe moștenea grosimea de 1 a contururilor câmpurilor, împreună cu un contur roz explicit. Doar butonul principal are acum `borderWidth: 0`; contururile câmpurilor rămân. Verdele folosește tokenul de succes, fără upgrade SDK.

## Fișiere modificate

Native:

- `apps/spottr-native/src/App.tsx`
- `apps/spottr-native/src/checkout/PaymentRecovery.tsx`
- `apps/spottr-native/src/checkout/PurchaseSuccessSheet.tsx`
- `apps/spottr-native/src/checkout/nativePayment.ts`
- `apps/spottr-native/src/checkout/paymentRecoveryStore.ts`
- `apps/spottr-native/src/checkout/paymentSheetOptions.ts`
- `apps/spottr-native/src/checkout/purchaseCompletion.ts`
- `apps/spottr-native/src/checkout/resultPresentation.ts` — nou
- `apps/spottr-native/src/checkout/useCheckoutController.ts`
- `apps/spottr-native/src/checkout/useCheckoutReservation.ts`
- `apps/spottr-native/src/screens/CheckoutReturnScreen.tsx`
- `apps/spottr-native/src/ui/AppSheet.tsx`

Next.js și logică comună:

- `apps/pulse-app/src/app/checkout/success/page.tsx`
- `apps/pulse-app/src/components/ui/ModalFrame.tsx`
- `apps/pulse-app/src/features/checkout/checkoutResult.module.css`
- `apps/pulse-app/src/features/checkout/resultPresentation.ts` — nou
- `packages/app-core/src/checkout/presentation.ts` — nou
- `packages/app-core/package.json`
- `packages/app-core/src/i18n/resources.ts` — numai textele rezultatului

Teste și raport:

- `apps/spottr-native/tests/browser-checkout.cjs`
- `apps/spottr-native/tests/native-payment.test.ts`
- `apps/spottr-native/tests/payment-recovery-ui.test.ts`
- `apps/spottr-native/tests/payment-recovery.test.ts`
- `packages/app-core/tests/checkout-presentation.test.ts` — nou
- `apps/pulse-app/scripts/checkout-result.browser.cjs` — nou
- acest raport

## Verificări executate

S-a folosit Node 24.18.0. Testele tsx/Chrome au necesitat execuție locală în afara sandboxului, deoarece acesta bloca `os.userInfo()` pe Windows. Nu au fost create plăți reale, modificate date partajate, făcute commituri sau deploymenturi. Portul utilizatorului 8081 a fost păstrat; preview-ul Next de QA a folosit 8084.

| Verificare | Comanda efectivă | Rezultat |
| --- | --- | --- |
| Native: logică, hooks, storage și navigare cu fixture-uri | Din `apps/spottr-native`: `node --import tsx --test tests/checkout*.test.ts tests/payment*.test.ts tests/native-payment.test.ts tests/purchase*.test.ts` | 104 trecute, 0 eșuate, 0 omise |
| Toată logica app-core | Din `packages/app-core`: `node --import tsx --test tests/*.test.ts` | 297 trecute, 0 eșuate, 0 omise |
| Next checkout și reguli de arhitectură | `node --test tools/check-architecture.test.cjs apps/pulse-app/scripts/checkout-*.test.cjs` | 13 trecute |
| Arhitectura surselor | `node tools/check-architecture.cjs` | OK |
| TypeScript native | `node apps/spottr-native/node_modules/typescript/bin/tsc --noEmit -p apps/spottr-native/tsconfig.json` | OK |
| Tipuri rute Next | Din `apps/pulse-app`: `node node_modules/next/dist/bin/next typegen` | OK |
| TypeScript Next | `node node_modules/typescript/bin/tsc --noEmit -p apps/pulse-app/tsconfig.json` | OK |
| TypeScript app-core | `node node_modules/typescript/bin/tsc --noEmit -p packages/app-core/tsconfig.json` | OK |
| Expo Web export | Din `apps/spottr-native`: `node ../../tools/sync-map-assets.cjs`, apoi `node node_modules/expo/bin/cli export --platform web --output-dir dist` | OK |
| Chrome: checkoutul Expo Web | `node apps/spottr-native/tests/browser-checkout.cjs` | Flux complet cu API/provider simulate; selector, promo race, validare, retry, anulare, returnuri invalide și același sheet între verificare/succes |
| Chrome: rezultat Next | `node apps/pulse-app/scripts/checkout-result.browser.cjs` pe preview 8084 | Verificare → pregătire → succes în aceeași instanță, trei porniri noi fără dismiss, recuperare, biletul exact, amânare, eșec/rambursare, mobil 390×844 și desktop 1280×800; fără erori browser |
| Diff | `git diff --check` | OK |

Regresia centrală simulează terminarea procesului după succesul vizibil, păstrează storageul și reconstruiește aplicația de trei ori fără dismiss. Separat sunt testate întreruperea înaintea confirmării, succesul ascuns/background, emiterea întârziată, offline, storage legacy, callbackuri duplicate, răspunsuri întârziate și schimbarea contului. În browserul Next cele trei relansări sunt navigări complete ale documentului cu localStorage păstrat.

## Dovezi și limite

Capturi locale sintetice, în `apps/spottr-native/artifacts/`:

- `checkout-summary.png` — checkoutul anterior restaurat
- `checkout-expo-result-verifying.png`
- `checkout-expo-result-success.png`
- `checkout-next-unified-result.png`
- `checkout-next-result-desktop.png`

Nu a fost disponibil un iPhone/Android conectat, Expo Go sau un development build instalat. Secvența fizică din app switcher nu a fost executată; testele lifecycle native simulează acele limite, iar Chrome verifică randarea web. PaymentSheet real, tastatura/gesturile native și cadrele butonului Stripe pe iOS/Android rămân de verificat pe dispozitiv. Nu s-au rulat plăți Stripe reale, un build Xcode/Android sau un build complet Next de producție.

Vizibilitatea pe ecran și scrierea în storage nu sunt atomic garantate față de orice terminare arbitrară a procesului. Marcajul este scris imediat după semnalele reale de vizibilitate; nu depinde de închiderea sheetului.
