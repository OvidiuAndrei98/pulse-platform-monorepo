# Spottr · Comisioane și rambursări Express

13 decembrie 2026 · verificare locală · ramura `staging`

**Activarea în producție rămâne blocată.** Nu am avut un sandbox Stripe izolat cu acces autorizat. Nu pot confirma numărul sau tipul conturilor existente, eligibilitatea platformei în România, debitarea efectivă a procesării ori rambursările din Dashboard. Nu am primit o eroare reală de la Stripe. Răspunsurile HTTP din teste provin de la un server local. Nu au existat tranzacții reale, modificări de infrastructură, migrări comune, commit, push sau deploy.

## Ce se schimbă

- API-ul calculează în bani întregi comisionul standard la subtotalul pozitiv după reduceri. Formula este `(S * 550 + 9999) / 10000 + 150`, cu împărțire întreagă. Verifică limitele înainte de conversii și blochează o vânzare absorbită dacă organizatorului i-ar rămâne zero sau mai puțin. Rezervările gratuite folosesc traseul fără plată. Promovările, TVA-ul biletelor și facturarea fiscală a organizatorului își păstrează regulile.
- Standardul și tarifele negociate au revizii. Un `per_order_bani` nenul indică baza pe comandă chiar dacă suma este zero. Valoarea NULL păstrează baza istorică pe bilet. Restricția existentă cere procent și componentă fixă împreună sau ambele nule. O derogare dezactivată moștenește tot standardul. Admin trebuie să declare explicit baza la editare.
- La o nouă rezervare cu plată, web și mobil trimit totalul și comisionul așteptate. Lipsa sau diferența unei sume produce `409 CHECKOUT_PRICE_CHANGED`, inclusiv când organizatorul absoarbe comisionul. Cererile deja asociate urmează traseul istoric de reluare. În baza de date rămân contul, sumele, baza, procentul, partea fixă, cine plătește, modelul și acceptarea politicii. Mesajele, documentele și rapoartele folosesc sumele comenzii.
- Se păstrează [Direct Charges](https://docs.stripe.com/connect/direct-charges) în contul organizatorului. Checkout și PaymentIntent primesc un singur `application_fee_amount`. Spottr suportă procesarea vânzării conform configurației cerute. Comisionul brut este distinct de profit. Studio separă valoarea biletelor, încasările, retururile, comisionul net și suma estimată organizatorului. Viramentele se verifică în Stripe. Situațiile incerte suspendă afișarea estimării.
- Soldul disponibil și viramentul bancar efectiv pot diferi de rezultatul pe comandă. Pentru plăți istorice, costurile procesatorului pot reveni în continuare organizatorului. Comenzile istorice rămân `legacy`.

## Rezultate locale în RON

| Comandă | Subtotal | Spottr brut | Client | Organizator |
|---|---:|---:|---:|---:|
| 1 × 100 sau 2 × 50 | 100,00 | 7,00 | 107,00 | 100,00 |
| 2 × 100 | 200,00 | 12,50 | 212,50 | 200,00 |
| 4 × 100 | 400,00 | 23,50 | 423,50 | 400,00 |
| 1 × 99 | 99,00 | 6,95 | 105,95 | 99,00 |
| 100 redus cu 20% | 80,00 | 5,90 | 85,90 | 80,00 |
| Organizatorul acoperă taxa la 1 × 100 sau 2 × 50 | 100,00 | 7,00 | 100,00 | 93,00 |
| Organizatorul acoperă taxa la 2 × 100 | 200,00 | 12,50 | 200,00 | 187,50 |
| Categorii de 60 și 40 | 100,00 | 7,00 | 107,00 | 100,00 |
| 8 × 60 și 8 × 40 | 800,00 | 45,50 | 845,50 | 800,00 |

## Cum se operează rambursările

1. Proprietarul caută comanda în Studio Finance, deschide detaliul sau folosește identificatorul complet în zona de rambursări. Verifică evenimentul, biletele și debitul brut. Pentru o comandă eligibilă introduce motivul și confirmă. O modificare între citire și trimitere cere o nouă previzualizare. Rolurile de acces, garderobă și cumpărător nu autorizează acest pas. La anulare, cererea așteaptă aprobarea administratorului. Opțiunile istorice de comision se aplică numai comenzilor vechi.
2. Workerul verifică plata pe contul original, rambursările existente și sumele în așteptare. Pentru 107 lei încasați, 100 lei disponibili pot fi insuficienți. Clientului i se datorează 107 lei. Un [refund în așteptare](https://docs.stripe.com/refunds) se urmărește până la confirmare. Se omite transferul invers și se cere explicit `refund_application_fee=false`. Operațiile externe sunt recitite din Stripe înainte de alte mișcări.
3. Un retur parțial impune verificarea accesului. Nu se ghicește care bilet a fost returnat. O anulare aprobată poate completa diferența confirmată. La rambursarea integrală se eliberează stocul și utilizarea codului promoțional o singură dată. Walletul, accesul online și noile liste offline exclud biletele. **Un dispozitiv deconectat poate folosi încă lista veche.** Resincronizați înainte de acces și după anulări. O încercare eșuată fără bani returnați eliberează blocarea de refund pentru un bilet altfel valid. O reversare după finalizare impune verificare manuală, fără reemitere.
4. Administratorul verifică în [raportul detaliat de taxe al platformei](https://docs.stripe.com/reports/all-fees) și în [rapoartele Direct Charges](https://docs.stripe.com/connect/direct-charge-buy-rate-reporting-overview) linia aferentă plății. Corelați identificatorul charge, contul, moneda, mediul și eventualele credite. Luați numai procesarea inițială nerecuperată. Excludeți application fee, abonamentele Connect, viramentele, penalitățile, disputele și costurile de operare. Dacă raportul nu permite atribuirea exactă, cereți confirmare Stripe și păstrați cazul deschis.
5. În Admin, la rambursări, introduceți responsabilitatea, costul verificat în bani, motivul și referința unică a dovezii. Folosiți o referință internă verificabilă, fără documente personale, chei sau linkuri de acces. Păstrați documentul în sistemul financiar autorizat. Aplicația înregistrează decizia și referința. Nu descarcă automat raportul și nu certifică autenticitatea acestuia. Fără dovadă, costul rămâne în curs de confirmare. Pentru un cost încă necunoscut, workerul reia verificarea la șase ore și escaladează după limita de zece încercări. Pentru o eroare Spottr confirmată se poate returna întregul comision chiar dacă valoarea procesării încă lipsește. Cazurile externe cu responsabilitate incertă rămân la verificare.
6. După confirmarea integrală a banilor clientului, [Application Fee Refunds](https://docs.stripe.com/api/fee_refunds/create) rulează separat pe platformă. Pentru organizator ținta este `max(0,F−C)`. Pentru Spottr este `F`. Se transferă numai diferența pozitivă după recitirea sumei deja returnate. Un excedent sau un deficit necesită verificare internă. Nu se debitează alte încasări. Corectați costul printr-o decizie nouă cu dovadă. La reluare după un rezultat incert se păstrează operația și suma inițială. Reconcilierea manuală este preferabilă unei operații noi când rezultatul extern rămâne incert.
7. Verificați coada de corecții a facturilor de bilete când opțiunea este activă. Verificați separat documentele lunare Spottr marcate pentru revizuire, inclusiv perioadele închise în timpul unei reglări. Facturarea lunară folosește comisionul câștigat după scăderea retururilor. Validarea și emiterea corecției pentru o factură lunară deja emisă necesită intervenție contabilă.

| Exemplu simulat | Client rambursat | Comision restituit | Debit net la refund | Sold final organizator | Sold final Spottr |
|---|---:|---:|---:|---:|---:|
| Organizator, F 7, C 2,61 | 107,00 | 4,39 | 102,61 | −2,61 | 0,00 |
| Eroare Spottr, F 7, C 2,61 | 107,00 | 7,00 | 100,00 | 0,00 | −2,61 |
| Taxă absorbită, F 7, C 2,50 | 100,00 | 4,50 | 95,50 | −2,50 | 0,00 |

Valorile lui C sunt date de test. Dacă s-a returnat deja 1 leu către organizator din ținta de 4,39 lei, ajustarea este 3,39 lei. Pentru C de 8 lei și F de 7 lei, diferența nerecuperată este 1 leu. Dacă s-au returnat deja 7 lei la o țintă de 4,39 lei, diferența este 2,61 lei.

## Verificări executate

| Comandă sau probă | Rezultat |
|---|---|
| `task db:generate` cu SQLC 1.31.1 și `pnpm run codegen` | SQLC și clientul API regenerate din surse |
| PostgreSQL 18 local, `goose up-to 20261212130000`, date sintetice, `goose up` | Upgrade până la 20261213030000. Standard 550 bps și 150 bani pe comandă. Tariful negociat de 225 bps și 65 bani pe bilet a rămas intact |
| PostgreSQL 18 local, `goose up` pe bază goală | Toate migrările aplicate. Standard verificat prin SQL |
| Din `api`, `go test -p 1 -count=1 ./...` | 24 pachete cu teste trecute, cu `ISOLATION_TEST_DATABASE_URL` și `TICKET_TEST_DATABASE_URL` îndreptate exclusiv spre bazele locale de test |
| Din `api`, `go test -p 1 -count=1 ./internal/payments -run 'TestExpress\|TestStudioCancellation' -v` | Reluare după completarea scenariilor de concurență, cod promoțional și factură. Au trecut cele 12 cazuri de preț și cele 5 scenarii de refund, plus testele Connect și anularea mixtă |
| `pnpm --filter @apps/pulse-app test` și `pnpm --filter @apps/spottr-native test` | 5 teste de arhitectură și 377 comune, 150 web și 955 native. Testele comune sunt numărate o singură dată |
| `tsc --noEmit -p <proiect>/tsconfig.json` | Fără erori pentru app-core, pulse-app și spottr-native |
| Chrome headless, 390 × 844, componentele OrderRefund montate separat cu API simulat | Studio, eroare la confirmare și Admin pe ambele interfețe. O rulare a semnalat o eroare la curățarea profilului temporar după aserțiuni. Repetarea a trecut integral |
| `git diff --check` și inspecția modificărilor | Fără erori de spațiere. Review independent al codului local 8,3/10 |

Testele cu SDK-ul Stripe și răspunsuri HTTP simulate inspectează parametrii pentru ambele fluxuri, inclusiv 54,25 lei încasați și 4,25 lei comision pentru un bilet de 50 lei. Testele de rezervare verifică separat cazurile de 107 și 7 lei. Au fost testate și reluările, retrimiterea aceleiași confirmări, conturile incompatibile, două login links generate la cerere și oprirea unei reluări tardive a creării contului.

Testele de refund acoperă 40 + 67 lei extern, starea pending urmată de succes sau eșec, concurența simulată Studio/Express, reîncercarea după răspuns pierdut la ajustarea de comision, corecția responsabilității și reversarea tardivă. Verifică și blocarea la acces, walletul, listele offline noi, stocul, codul promoțional, unicitatea corecției de factură și restricțiile pentru roluri. Scenariul cu fonduri insuficiente simulează răspunsul pending. Nu interoghează un sold bancar. Niciun furnizor de facturare sau email nu a fost contactat pentru aceste probe.

**Limitele verificării.** Nu s-au rulat plăți sau refunduri în Stripe, o sesiune end-to-end asupra unei instalări găzduite, un onboarding real, confirmarea linkurilor pe dispozitive fizice ori livrări reale de webhook. Nici expirarea unui termen de 23 de ore, nici întreruperea serviciului nu au fost așteptate în timp real. Testele reproduc stările persistate și erorile de rețea. Un cont de test nu dovedește de unul singur costul de producție.

## Activare, în ordine

1. Confirmați cu Stripe eligibilitatea Spottr și a conturilor din România pentru Direct Charges, [Managed Risk](https://docs.stripe.com/connect/risk-management/managed-risk), Stripe-hosted onboarding și Express Dashboard. Verificați versiunea instalată `stripe-go/v85 v85.2.0`, API `2026-05-27.dahlia`, versiunea evenimentelor și compatibilitatea contractului de procesare. Stripe trebuie să confirme separat răspunderea pentru soldurile negative. Nu comutați la pierderi în sarcina platformei. Cereți confirmare contractuală și contabilă pentru costul eligibil, documentele de corecție, excepțiile obligatorii, comunicarea și dovada acceptării politicii.
2. Inventariați în mod protejat asocierile, tentativele de creare și comenzile pe fiecare mediu. Păstrați asocierile istorice și accesul necesar reconcilierii. Verificați [responsabilitățile din Accounts v2](https://docs.stripe.com/connect/accounts-v2/connected-account-configuration) și [regulile de facturare pentru plăți directe](https://docs.stripe.com/connect/direct-charges-fee-payer-behavior). Doar valoarea exactă `application` este acceptată pentru `fees_collector`.
3. Pregătiți mediul izolat și configurați [destinațiile Stripe și secretele lor](stripe-accounts-v2.md). Starea conturilor vine de la destinația Thin a platformei. Cele două destinații Snapshot gestionează plățile, rambursările, comisioanele și revocarea accesului. Verificați că Dashboard permite [gestionarea refundurilor în Express](https://docs.stripe.com/connect/customize-express-dashboard).
4. În fiecare mediu, înainte de upgrade, faceți backup și inventariați comenzile în curs, reviziile tarifelor, documentele și joburile restante. Opriți temporar inițierea de plăți și scrierile vechi inclusiv workerii. Păstrați livrările de webhook pentru reluare. Aplicați, în ordine, migrările `20261213010000`, `20261213020000`, `20261213030000` și `20261213040000`. Verificați standardul, derogările și comenzile legacy. Instalați numai API-ul și workerii compatibili, apoi web și mobil. Goliți datele de afișare vechi și cereți actualizarea versiunilor mobile care nu trimit comisionul. Verificați că comenzile deja deschise pot fi reconciliate cu valorile originale.
5. În sandbox, verificați mai întâi că Spottr poate crea configurația Express dorită. Citiți contul prin Accounts v2 și confirmați `dashboard=express` și valorile `fees_collector=application`, `requirements_collector=stripe`, `losses_collector=stripe` din `defaults.responsibilities`. Confirmați RO, RON, cardurile, transferurile, viramentele și cerințele scadente. Testați pierderea unei capabilități, deconectarea explicită a unui cont Full de test, reconectarea și două [linkuri Express](https://docs.stripe.com/api/accounts/login_link/create) separate. Pentru refuzuri, tentative vechi și răspunsuri pierdute urmați [procedura de recuperare](stripe-accounts-v2.md#recuperare).
6. În sandbox testați pe web și pe telefon două comenzi distincte de 100 lei. Confirmați în contul conectat charge de 107 lei și 100 lei pentru organizator, iar pe platformă 7 lei brut și costul de procesare facturat platformei. Repetați cu taxa absorbită pentru 100 și 93 lei. Verificați retrimiterea evenimentelor și emiterea unică. Inițiați câte o rambursare din Studio și din Express pe comenzi diferite. Înregistrați înainte și după soldurile, statusurile charge/refund, suma confirmată, application fee, suma deja returnată și suma ajustată. Testați lipsa fondurilor și o anulare mixtă. Dacă rapoartele de test omit facturarea, obțineți confirmarea Stripe înainte de activare.
7. În producție, după instalare, organizatorii eligibili pot începe configurarea și vânzările cu cheile live. Verificați starea conturilor și monitorizați erorile de configurare, conflictele de preț, vârsta ultimelor verificări, soldurile în așteptare și diferențele de reconciliere. Reparația automată citește loturi de maximum patru comenzi, cu interval minim de 12 ore între verificări și fereastră de 60 de zile pentru comenzile rambursate. Webhookurile și verificarea manuală rămân importante.

## Revenire controlată

Opriți temporar inițierea de noi sesiuni de onboarding și plăți la nivelul serviciului. Păstrați rutele de confirmare, webhookurile, comenzile și workerii compatibili. Dacă problema privește mișcarea banilor, suspendați execuția afectată, comparați operațiile persistate cu Stripe și reluați doar diferențele confirmate. Păstrați cheile, auditul și versiunile politicilor. Nu rulați Down și nu porniți binarele vechi peste comenzi Express. Corectați înainte printr-o versiune compatibilă. Orice modificare ulterioară a tarifului standard se face cu revizie și bază explicită, pentru comenzi viitoare.

## Fișiere cu modificări de conținut

- `api/cmd/app.go`
- `api/db/generated/admin_directory.sql.go`
- `api/db/generated/commissions.sql.go`
- `api/db/generated/events.sql.go`
- `api/db/generated/models.go`
- `api/db/generated/organizer.sql.go`
- `api/db/generated/querier.go`
- `api/db/generated/refunds.sql.go`
- `api/db/generated/tickets.sql.go`
- `api/db/queries/admin_directory.sql`
- `api/db/queries/commissions.sql`
- `api/db/queries/events.sql`
- `api/db/queries/organizer.sql`
- `api/db/queries/refunds.sql`
- `api/db/queries/tickets.sql`
- `api/internal/database/migrations/20261213010000_express_order_fees.sql`
- `api/internal/database/migrations/20261213020000_refund_history.sql`
- `api/internal/database/migrations/20261213030000_connect_creation_attempts.sql`
- `api/internal/events/events.go`
- `api/internal/events/responses.go`
- `api/internal/organizer/commissions.go`
- `api/internal/organizer/commissions_integration_test.go`
- `api/internal/organizer/directory.go`
- `api/internal/organizer/organizer.go`
- `api/internal/organizer/responses.go`
- `api/internal/outings/group_projection.go`
- `api/internal/outings/group_projection_state.go`
- `api/internal/outings/planning_read.go`
- `api/internal/outings/plans.go`
- `api/internal/outings/transfers.go`
- `api/internal/payments/checkout.go`
- `api/internal/payments/checkout_idempotency_integration_test.go`
- `api/internal/payments/checkout_return_integration_test.go`
- `api/internal/payments/checkout_test.go`
- `api/internal/payments/commissions_test.go`
- `api/internal/payments/connect.go`
- `api/internal/payments/connect_test.go`
- `api/internal/payments/connect_webhook.go`
- `api/internal/payments/event_vat_test.go`
- `api/internal/payments/express_flow_integration_test.go`
- `api/internal/payments/express_prices_integration_test.go`
- `api/internal/payments/express_refunds.go`
- `api/internal/payments/express_refunds_test.go`
- `api/internal/payments/free_booking_security_integration_test.go`
- `api/internal/payments/invoice_service_fee_test.go`
- `api/internal/payments/outing_recipients.go`
- `api/internal/payments/outing_recipients_integration_test.go`
- `api/internal/payments/payment_sheet_integration_test.go`
- `api/internal/payments/permanent_group_recipients_integration_test.go`
- `api/internal/payments/recipient_recovery_integration_test.go`
- `api/internal/payments/refund_workflow.go`
- `api/internal/payments/studio_cancellation_integration_test.go`
- `api/internal/payments/studio_refunds.go`
- `api/internal/payments/webhook.go`
- `api/internal/promotions/invoicing_security_integration_test.go`
- `api/internal/router/router.go`
- `api/internal/simulator/engine.go`
- `apps/pulse-app/src/app/admin/CommissionsPanel.tsx`
- `apps/pulse-app/src/app/admin/presentation/CancellationReviewPanel.tsx`
- `apps/pulse-app/src/app/dashboard/components/RefundAttentionList.tsx`
- `apps/pulse-app/src/app/dashboard/components/StripeAccountPanel.tsx`
- `apps/pulse-app/src/app/dashboard/finance/OrderRefund.tsx`
- `apps/pulse-app/src/app/dashboard/finance/StudioDocuments.tsx`
- `apps/pulse-app/src/app/dashboard/finance/StudioFinance.tsx`
- `apps/pulse-app/src/components/organizer/AgreementAcceptance.tsx`
- `apps/pulse-app/src/features/checkout/useTicketCheckout.ts`
- `apps/pulse-app/src/features/scanner/useTicketValidation.contracts.ts`
- `apps/spottr-native/src/admin/CommissionsPanel.tsx`
- `apps/spottr-native/src/admin/data.ts`
- `apps/spottr-native/src/admin/presentation/CancellationReviewPanel.tsx`
- `apps/spottr-native/src/admin/presentation/RefundReviewPanel.tsx`
- `apps/spottr-native/src/checkout/errors.ts`
- `apps/spottr-native/src/checkout/useCheckoutController.ts`
- `apps/spottr-native/src/dashboard/StripeAccountPanel.tsx`
- `apps/spottr-native/src/dashboard/data.ts`
- `apps/spottr-native/src/data/events.ts`
- `apps/spottr-native/src/studio/FlowDocuments.tsx`
- `apps/spottr-native/src/studio/FlowFinance.tsx`
- `apps/spottr-native/src/studio/OrderRefund.tsx`
- `apps/spottr-native/tests/checkout.test.ts`
- `apps/spottr-native/tests/commissions.test.ts`
- `engineering/express-settlement.md`
- `packages/api-client/src/openapi.json`
- `packages/api-client/src/schema.d.ts`
- `packages/api-schema/main.tsp`
- `packages/app-core/src/admin/commissions.ts`
- `packages/app-core/src/dashboard/financialStudio.ts`
- `packages/app-core/src/events/serviceFee.ts`
- `packages/app-core/src/i18n/resources.ts`
- `packages/app-core/src/legal/publicLegalDocuments.ts`
- `packages/app-core/src/studio/filterCopy.ts`
- `packages/app-core/src/studio/finance.ts`
- `packages/app-core/tests/express-settlement.test.ts`
- `packages/app-core/tests/studio-finance.test.ts`
- `packages/app-core/tests/studioDocuments.test.ts`
