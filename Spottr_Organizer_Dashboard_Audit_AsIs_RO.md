# SPOTTR — Audit al dashboardului organizatorului

**Referință:** checkout local din 11 decembrie 2026, `HEAD 7b7e5b1`. Denumirile din hărți sunt cele din interfața în engleză. Interfața are resurse comune RO/EN. Rutele din acest document sunt căi ale aplicației, iar endpointurile sunt relative la `/api/v1`.

## 1. Rezumatul dashboardului actual

Dashboardul are două implementări. Webul este în `apps/pulse-app`, pe Next.js App Router 16.4.3 și React 19.2, cu Tailwind 4, Framer Motion și i18next. Aplicația din `apps/spottr-native` folosește Expo 58.1, React Native 0.88, React Navigation și TanStack Query. Versiunea Expo Web randată în Chrome folosește codul dashboardului React Native. Cele două aplicații consumă același API Go/PostgreSQL și folosesc reguli, tipuri, localizări și tokenuri comune din pachetele SPOTTR.

Dashboardul grupează patru tipuri de activități:

- **Pregătirea evenimentului:** imagine, date, locație, line-up, bilete, TVA, publicare, invitații, coduri promo, anunțuri și anulare.
- **Operațiuni la eveniment:** scanare, istoricul validărilor, accesul pe echipe și link, operare offline și garderobă.
- **Cont și bani:** verificarea firmei și a acordului, Stripe Connect, încasări estimate, rambursări care necesită atenție, facturile SPOTTR și integrarea de facturare a organizatorului.
- **Promovare și utilizare personală:** promovări plătite cu afișaj și statistici, profilul public, securitatea contului și achizițiile personale.

Contextul diferă între secțiuni. Events, Manage și scanarea lucrează pe un eveniment. Finance, Invoicing, Profile și Promotions pornesc de la cont. Purchases folosește același cont în rol de cumpărător. În cod apar separat informațiile despre public, istoricul scanărilor, ordinele personale și totalurile agregate ale vânzărilor.

## 2. Harta navigației

### 2.1 Next.js

`/dashboard` afișează prezentarea contului și este destinația implicită după autentificarea unui organizator fără `returnTo`. Intrarea prin profilul din navbar ajunge la `/users/me`, care redirecționează un organizator sau admin la `/dashboard/profile`. `DataProviderContext.tsx` gestionează autentificarea rutelor protejate. `DashboardAccessGuard.tsx` verifică apoi accesul în workspace. Fluxul de login poate consuma `returnTo` atunci când linkul de intrare îl trimite; guardul general redirecționează simplu la `/login`.

| Poziție sidebar | Etichetă | Rută | Scop și componentă în `apps/pulse-app/src/app/dashboard/` |
|---|---|---|---|
| 1 | Dashboard | `/dashboard` | Prezentarea contului și a evenimentelor, `page.tsx`. |
| 2 | Profile | `/dashboard/profile` | Identitate publică, setări cont, firmă, `profile/page.tsx`. |
| 3 | Ticket validation | `/dashboard/ticket-validation` | Selectare eveniment, Scan, Team, linkuri de acces, istoric, `ticket-validation/page.tsx`. |
| 4 | Finance | `/dashboard/finance` | Totaluri, activitate pe eveniment, Stripe Connect și facturi SPOTTR, `finance/page.tsx`. |
| 5 | Cloakroom | `/dashboard/wardrobe` | Operațiuni și configurare garderobă, `wardrobe/page.tsx` → `features/wardrobe/Wardrobe.tsx`. |
| 6 | Invoicing | `/dashboard/invoicing` | Oblio/SmartBill și facturi de bilete, `invoicing/page.tsx`. |
| 7 | Purchases | `/dashboard/purchases` | Bilete cumpărate și comenzi personale, `purchases/page.tsx`. |
| 8 | Events | `/dashboard/events` | Căutare și listă filtrabilă, `events/page.tsx`. |
| 9 | Promotions | `/dashboard/promotions` | Alegere campanie, plată, statusuri și rezultate, `promotions/page.tsx`. |
| Acțiune | New event | `/dashboard/events/new` | Editor în trei pași, `events/new/page.tsx` și `components/EventsForm.tsx`. |
| Footer | Log out | Acțiune de sesiune | Delogare prin provider. În lista mobilă, `/logout` este un identificator de acțiune, tratat în handler. |

Sidebarul desktop are 240 px, este fix și apare de la 768 px. Headerul sticky are breadcrumb pe ambele dimensiuni. Sub 768 px, meniul principal este banda orizontală din header, în ordinea **Dashboard → Ticket validation → Events → Cloakroom → Promotions → New event → Finance → Invoicing → Profile → Purchases → Log out**. Navigația publică de jos este randată la nivelul aplicației și coexistă cu shellul dashboardului pe rutele obișnuite. Surse: `dashboard/layout.tsx`, `components/DashboardSidebar.tsx`, `components/DashboardSliderMenu.tsx`, `src/components/BottomNav.tsx`.

| Intrare contextuală sau ascunsă | Acces și efect |
|---|---|
| **Edit event** | `/dashboard/events/[eventId]`, din cardurile Dashboard/Events. Aliasul `/dashboard/events/edit?eventId=…` reutilizează `DashboardEventPageClient.tsx`. Taburile sunt Details, Lineup, Tickets și Manage. Aliasul depinde de query string. |
| **Events filtrat** | `/dashboard/events?filter=upcoming` sau `?filter=completed`, folosit de See all. Lista acceptă și celelalte filtre din cod. |
| **Company verification** | În Ticket validation pe web. Acțiunile din Profile și Stripe Connect trimit acolo. |
| **Organizer Agreement / How Stripe Connect works** | `/organizers/agreement` și `/organizers/stripe-connect`. Documente publice, accesate contextual. Acceptarea acordului este o acțiune de cont; documentația Stripe deschide și acordul. |
| **Validare / garderobă în afara dashboardului** | Aliasul public `/ticket-validation` redirecționează spre dashboard. `/wardrobe` este intrarea separată pentru utilizator sau personal. Linkurile și QR-urile Quick access au ecran de scanare separat, cu token limitat. |
| **Revenire Stripe** | `stripe` pe Dashboard este redirecționat spre Finance. Promotions citește parametrii de revenire și verifică starea campaniei; `/organizers/native-return` este landing pentru întoarcerea în aplicația nativă. |
| **Meniu mobil lateral** | `DashboardSidebar.tsx` conține backdrop, animație și gest de închidere. Butonul care l-ar deschide are clasa `hidden` la toate dimensiunile, deci meniul mobil curent este banda din header. |

### 2.2 React Native și Expo Web

Organizatorul deschide Profile din bara principală și ajunge implicit la **Dashboard** (secțiunea `overview`). Pe iOS workspace-ul este integrat în stackul Profile; pe Android și Expo Web este deschis prin ruta Dashboard din stackul rădăcină. Pentru admin, Profile intră întâi în Admin, iar dashboardul are o scurtătură **Administration** către acel workspace. Headerul local și navbarul principal sunt două straturi separate. Surse: `apps/spottr-native/src/App.tsx`, `navigation/MainTabBar.tsx`, `navigation/profileStackRouter.ts`, `dashboard/DashboardScreen.tsx`.

| Lățime logică | Ordine actuală |
|---|---|
| ≥768 | Sidebar: Dashboard → Profile → Ticket validation → Cloakroom → Finance → Invoicing → Purchases → Events → Promotions. New event separat, apoi Log out în footer. Breadcrumb în header. |
| <768 | Breadcrumb și bandă orizontală: Dashboard → Ticket validation → Cloakroom → Events → Promotions → New event → Finance → Invoicing → Profile → Purchases → Log out. Cloakroom precede Events, invers față de Next.js mobil. Headerul păstrează selecția vizibilă prin scroll; pe Expo Web tratează și drag cu mouse-ul. |
| Validator | Profile și Ticket validation. Scannerul se poate deschide și ca ecran standalone din Profile; organizatorul îl vede și în dashboard. |

`DashboardNavigation.tsx` mapează fiecare etichetă la o secțiune. `DashboardScreen.tsx` comută secțiunea local, prin stare React, și reinițializează scrollul la schimbarea cheii. Pentru acces direct, linkingul expune `/dashboard/:section?`. Lista de rute din tabel este utilă și pentru Expo Web. Sursa pentru aliasuri este `navigation/links.ts`.

| Ecran | Secțiune sau cale React Native | Componentă din `apps/spottr-native/src/` |
|---|---|---|
| Dashboard / Events | `/dashboard`, `/dashboard/events?filter=…` | `dashboard/DashboardOverview.tsx`, `DashboardEvents.tsx`. Clickul pe eveniment deschide editorul cu ID. |
| Create / Edit event | `/dashboard/new`, `/dashboard/edit?eventId=…` | `dashboard/EventEditor.tsx`; linkingul convertește adresele web de create/edit. |
| Ticket validation | Secțiunea `scanner`; standalone `/ticket-validation`, `/ticket-validation/:eventId/history` | `scanner/ScannerScreen.tsx`, `ScannerHistoryScreen.tsx`, `QuickScannerScreen.tsx` la `/scan`. |
| Cloakroom | Secțiunea `wardrobe` și standalone `/wardrobe` | `wardrobe/WardrobeScreen.tsx`. |
| Finance / Invoicing / Promotions | `/dashboard/finance`, `/dashboard/invoicing`, `/dashboard/promotions` | `dashboard/FinanceSummary.tsx`, `StripeAccountPanel.tsx`, `Finance.tsx` (Invoicing), `Promotions.tsx`. |
| Profile / My purchases | `/dashboard/profile`, `/dashboard/purchases` | `dashboard/DashboardAccount.tsx`. |
| Company / documente | `/dashboard/company`, `/dashboard/agreement`, `/dashboard/stripe-info` | `dashboard/DashboardCompany.tsx`, `OrganizerDocuments.tsx`. Company este accesată din Profile și Connect. Documentele au shell propriu, cu linkuri între ele. |

### 2.3 Roluri și vizibilitate

| Rol sau condiție | Comportament actual |
|---|---|
| Vizitator | Cererea de autentificare păstrează intenția către dashboard; acordul și informațiile Stripe sunt publice. |
| Cont obișnuit | Nu primește secțiunile de organizator. Pe web, guardul redirecționează spre profil dacă API-ul nu găsește acces de validare. Un pachet offline pregătit poate permite intrarea în scanner în anumite erori, cu excluderea refuzurilor HTTP 4xx. Pe Expo, dashboardul deschis de un cont obișnuit reduce conținutul la scanner, unde lista și permisiunile sunt încărcate pentru actorul curent. |
| Staff validare | Acces pe eveniment atribuit. **Team** și **Quick access** sunt pentru `canManage`; personalul are traseul de lucru la poartă și istoricul permis. Accesul temporar prin QR/link are identitate și expirare separate. |
| Personal garderobă | Permisiuni separate de validarea biletelor. Accesul vine din lista de evenimente autorizate pentru garderobă. Setup/Team sunt condiționate de administrarea garderobei. |
| Organizator / admin | Ambele roluri trec poarta UI de organizator. Endpointurile de eveniment și finanțe verifică suplimentar actorul și proprietatea. Rolul admin are workspace separat pentru verificarea firmei, revizuirea anulărilor și comisioane; dashboardul de organizator folosește contextul contului curent. |
| Firmă lipsă, în așteptare sau respinsă | Există flux de înregistrare/verificare a firmei. Accesul la shell precede eligibilitatea acțiunilor. Crearea și publicarea, biletele plătite și onboardingul Stripe au verificări de eligibilitate în API. |

## 3. Inventarul paginilor

### 3.1 Dashboard

1. Header **Organizer account**, subtitlu de prezentare. Cardul mare este **Live event** sau **Next event**, cu banner, titlu, dată, locație și două badge-uri când informația există, Sold și Scanned. Clickul intră în editorul acelui eveniment.
2. Scurtături **New event** și **New promotion**.
3. **Next events**, apoi **Past events**. În fiecare secțiune, cardurile trec de la o coloană pe mobil la două coloane de la `sm`. Maximum 4, respectiv 2 carduri; restul prin See all. Cardul are titlu, dată și locație. Lista de evenimente următoare goală oferă acțiunea de creare.
4. Loadingul folosește skeletonuri. Fără un eveniment eligibil, cardul mare lipsește. Expo are mesaj/retry pentru eroarea fără cache. Codul Next consumă lista și loadingul aici, dar nu randă `eventsError`, deci eroarea inițială poate duce la mesajele de listă goală.

Evenimentul live este publicat și în intervalul start–final. Are prioritate asupra următorului eveniment, ales crescător după start dintre published/scheduled/draft cu date valide. Check-in-urile anticipate nu schimbă eticheta live. Counterul Scanned la zero este ascuns, iar pentru vânzare externă sunt ascunse ambele. Nu există selector global de perioadă sau grafice pe această pagină. Surse: `dashboard/page.tsx`, `DashboardOverview.tsx`, `packages/app-core/src/events/dashboardFeatured.ts`, `dashboardEvents.ts`.

### 3.2 Events

Titlu, rezumat **total · published** și **New event**, apoi căutare după titlu și filtre **All, Upcoming, Published, Scheduled, Draft, Completed**, apoi carduri. Căutarea este locală, fără diferență de majuscule, iar filtrele sunt criterii locale aplicate răspunsului cu toate evenimentele. Live precedă upcoming, apoi evenimentele trecute, ordonate după final descrescător; cele care nu intră în aceste categorii vin la urmă. Un eveniment poate intra în Completed la trecerea orei de final, înaintea actualizării statusului persistat.

Cardul arată imagine, status, dată și locație. Pentru publicațiile programate apare și ora publicării. Conținutul poate include bilete, venit, încasări totale sau public estimat (participare și interes), în funcție de date și tipul de ticketing. Statusurile de anulare au etichete separate. Cardurile deschid editarea; lista nu are paginare sau picker de sortare. Webul ține filtrul în URL, căutarea în stare locală. În Expo, intrarea din Dashboard păstrează filtrul cerut pentru acea navigare, iar apăsarea tabului Events setează All.

Există skeleton/loading și mesajul **No events match your filters** atât pentru lipsa evenimentelor, cât și pentru căutare fără rezultat. Next afișează mesajul de eroare și un hint; Expo afișează retry. Surse: `dashboard/events/page.tsx`, `dashboard/DashboardEvents.tsx`, `packages/app-core/src/events/dashboardEvents.ts`.

### 3.3 Create event, Edit event și Manage

**Create event.** Breadcrumb/link de revenire, titlu și subtitlu, apoi wizardul **About the event → When & where → Access & publishing**.

| Pas | Conținut de sus în jos | Acțiuni și validare |
|---|---|---|
| About the event | Titlu, banner, categorie/gen și vibe, descriere. Line-up opțional, expandabil: căutare Spotify sau adăugare manuală, listă de artiști, editare/ștergere. | Încarcă, înlocuiește sau elimină bannerul. Datele obligatorii și line-upul incomplet blochează avansarea. |
| When & where | Dată și oră de început/final, locație, oraș și selecție de adresă/punct pe hartă prin componentele de locuri existente. | Ordinea orelor și datele de locație sunt validate. Locația selectată poate aduce coordonate și Google Place ID. |
| Access & publishing | Ticketing SPOTTR/extern, lista tipurilor de bilete sau URL, TVA și cine suportă comisionul pentru biletele interne, sumar și Publish status. | Fiecare tip are nume, preț, capacitate, interval de vânzare și detalii. Draft, Scheduled (dată viitoare), Published. Butonul final se adaptează stării. |

**Edit event.** Titlu Edit event, status/bandă pentru cazurile doar-citire, apoi **Details** (date, locație, publishing), **Lineup**, **Tickets** și **Manage**. Erorile de validare trimit utilizatorul la secțiunea care conține câmpul. Finalul formularului are **Save changes**; Manage are propriile acțiuni. După creare/salvare validă se revine la Events; eșecul afișează feedback și datele rămân în editorul montat. În Next, editorul folosește un skeleton la încărcare și un mesaj simplu la eșec. Expo oferă Retry. Evenimentele finalizate și statusurile de anulare blochează editarea. Pentru finalizat/anulat există **Use as template**, care copiază configurația într-un draft separat, resetează statusul, datele și identificatorii tipurilor de bilete, și deschide noul editor. Navigarea între pași păstrează formularul; ieșirea din editor poate pierde modificările nesalvate.

**Manage** este la nivel de eveniment. Compoziția diferă între platforme:

- **Invitations** și **Promo codes** sunt blocuri separate în Next și deschid drawere din pagina de editare. Expo oferă segmente în Manage și un panou comun pentru cele două. Acțiunile sunt condiționate de ticketingul intern și de starea editabilă.
- **Invitations** include tip de bilet opțional, etichetă și cantitate, cu grupare pe loturi și statusuri active/used/revoked/expired, conform răspunsului API. O invitație poate deschide previzualizarea QR. Există export PDF, share/export unde este disponibil, revocare și ștergere permanentă pentru invitațiile eligibile, inclusiv operații pe lot. Câmpurile de creare din dashboard sunt eticheta/tipul/cantitatea. Invitația folosită nu poate fi revocată din UI.
- **Promo codes** include cod normalizat, reducere procentuală de 1–90%, limită opțională de utilizări, listă cu utilizări și status, cu dezactivare. Codurile reduc prețul biletului în checkout; fila Promotions cumpără vizibilitate.
- **Organizer updates** prezintă compozitor cu text/imagine și lista anunțurilor existente, cu publicare și ștergere condiționate. Anunțurile sunt ale organizatorului și asociate evenimentului publicat; ajung în feed conform regulilor serverului.
- **Event cancellation** afișează starea cererii și, când e eligibil, modalul de solicitare cu motiv și date justificative. După submit, statusul trece în pending; aprobarea și rambursarea se gestionează prin fluxul administrativ. **Delete event** are confirmare separată și poate fi refuzat când există obligații față de bilete/cumpărători.

Surse Next: `dashboard/components/EventsForm.tsx`, `EventCancellationManager.tsx`, `OrganizerUpdatesManager.tsx`, `PromoCodeManager.tsx`, `InvitationManager.tsx`, `src/features/events/form/`. Surse Expo: `EventEditor.tsx`, `EditorBanner.tsx`, `EditorTickets.tsx`, `EditorLineup.tsx`, `EventManagement.tsx`, `ManagementPanel.tsx`.

### 3.4 Ticket validation

1. **Fără eveniment selectat:** titlu, explicație și selector cu evenimentele la care contul are acces. Sunt tratate încărcarea, lista goală și eșecul. În web poate apărea verificarea firmei, inclusiv formularul CUI + denumire + acceptarea acordului; pending afișează **Verify again**, iar firma aprobată are rezumat. În React Native există pagina dedicată Company și indicii despre firmă în traseul scannerului.
2. **Cu eveniment selectat:** titlu/date, acțiune de schimbare a evenimentului, tabul **Scan** și, pentru cei cu `canManage`, **Validation team** și **Quick access**. Schimbarea evenimentului este blocată în timpul operațiunilor relevante.
3. **Scan:** intrare manuală prin cod, deschiderea camerei, rezultat valid / duplicat / invalid și feedback audio unde runtime-ul îl suportă. Zona de poartă nativă afișează conectivitatea, scanările în așteptare și acțiunile de pregătire/sincronizare. Se poate opri sunetul. Lipsa camerei sau a pachetului offline produce feedback specific.
4. **Istoric:** acces din scanner. Next afișează istoria proprie în drawer lateral; aplicația nativă are ecranul `ScannerHistoryScreen`, cu actor/poartă și mod de listare în funcție de permisiuni. Istoricul de scanare este distinct de raportul vânzărilor și de lista de interes din pagina publică a evenimentului.
5. **Team:** adăugare după email, listă de conturi și eliminare cu confirmare. Se modifică dreptul de validare pentru evenimentul ales. Adăugarea necesită un cont eligibil. **Quick access:** se creează o intrare cu etichetă și durată, se afișează QR/link pentru operator și lista acceselor. Managerul poate să le revoce; valabilitatea și rolul sunt verificate de API. Managerul de acces SPOTTR nu este un sistem general de roluri la nivelul organizației.

Surse Next: `dashboard/ticket-validation/page.tsx`, `features/scanner/useTicketValidation.ts` și `features/scanner/presentation/` (ValidationScanPanel, ValidationStaffPanel, ValidationAccessPanel și ValidationCompanySetup). Surse native: `scanner/ScannerScreen.tsx`, `ScannerEventList.tsx`, `ScannerPanel.tsx`, `ScannerPreparation.tsx`, `ScannerManagement.tsx`, `ScannerHistoryScreen.tsx`.

### 3.5 Cloakroom

Garderoba are propriul selector de eveniment cu căutare și cere alegerea explicită înainte de operațiuni. Listele separă evenimentele active de celelalte. După selectare apar numele, starea, capacitatea/zonele și bara de acțiuni. Etichetele, în ordine, sunt **Receive → Return → Unclaimed → Activity → Setup**, cu Setup rezervat managerilor. În Setup apar filele pentru zone/obiecte și echipă. Rutele standalone au și experiența cumpărătorului, **My belongings**, pentru a vedea și confirma depunerile proprii.

| Zonă | Conținut și efect |
|---|---|
| Receive | Identifică persoana prin QR de cont sau introducere/căutare disponibilă în formular. Selectează categoria și numărul obiectelor (haină, geantă, rucsac), apoi o zonă compatibilă cu loc liber. Fluxul rezervă un slot, cere confirmarea și afișează eticheta pentru depozitare. Se poate întrerupe rezervarea; UI protejează operațiunea activă când se încearcă schimbarea taskului. |
| Return | Caută depunerile prin QR/identificator, listează obiectele active, permite retur parțial sau complet și cere confirmarea acțiunii. |
| Unclaimed | Rezumat și listă distinctă de obiecte nerevendicate. Operațiunea de recuperare cere acces specific și confirmare. |
| Activity | Listă/audit de depuneri și operațiuni, cu filtre și încărcare incrementală cu cursor în zonele în care răspunsul o oferă. |
| Setup | Configurează zonele cu nume, prefix, tip și capacitate, starea disponibilă și conturile echipei prin email/rol. Limitele de capacitate, permisiunile și revizia unei zone sunt verificate în tranzacția serverului. |

Există stări pentru lipsă eveniment/acces, zonă indisponibilă, lipsă rezultate, încărcare și conflict la comandă. Scannerul de garderobă citește identificatorul persoanei, iar scannerul de acces validează bilete și invitații. Workerul de păstrare curăță operațiunile rezolvate după fereastra de 7 zile și păstrează înregistrările obiectelor încă neridicate. Surse — `features/wardrobe/Wardrobe.tsx`, `wardrobe/WardrobeScreen.tsx`, `packages/app-core/src/wardrobe/flow.ts`, `packages/app-core/src/wardrobe/model.ts`, `api/internal/wardrobe/wardrobe.go`, `api/internal/wardrobe/retention.go`.

### 3.6 Finance

1. **Finance**, subtitlu și **Open Stripe dashboard** când contul Connect este gata. Deschide Stripe cu un link generat la cerere. Există feedback separat dacă generarea eșuează.
2. Carduri **Gross revenue**, **SPOTTR fee**, **Estimated payout**, **Tickets sold**. Taxele istorice de facturare apar dacă există sume în date. Nota precizează comisionul, diferența dintre estimare și procesarea Stripe, și tratamentul rambursărilor.
3. Avertizare pentru rambursări care necesită atenție, apoi lista cazurilor: comandă/eveniment, sumă și stare, posibilitate de reverificare la Stripe și refresh al totalurilor. Disponibilitatea acțiunii depinde de status.
4. **Activity by event**, tabel pe ecran lat și rânduri în stivă pe mobil. Eveniment, bilete, total încasat de la client, comision și estimare. Sunt incluse evenimente cu vânzări sau comision păstrat; 10 rânduri/pagină, paginare locală. Există o stare pentru lipsa activității.
5. **SPOTTR invoices**, facturile lunare de comision ale platformei, cu stare și deschidere/descărcare când există `documentUrl`. Erorile și lista goală sunt distincte.
6. Cardul **Stripe payments** și starea firmei. Acces la configurare, explicarea Stripe, acceptarea acordului, conectare/continuare, refresh și deconectare cu confirmare. Expo compune direct `Finance` și `StripeAccountPanel` în același ecran.

Calculul este pe toate evenimentele proprii returnate de API, fără control de interval. **Customer total / Gross revenue** afișat = suma din coloana RON din comenzile completate + taxa de ticketing plătită de cumpărător convertită din bani. **Estimated payout** = customer total minus comisionul SPOTTR raportat, înainte de costurile Stripe. SQL îndepărtează comenzile integral rambursate din venitul confirmat, dar poate păstra comisioane eligibile rămase. Factura de platformă are propria perioadă lunară. Surse: `dashboard/finance/page.tsx`, `dashboard/components/StripeAccountPanel.tsx`, `dashboard/FinanceSummary.tsx`, `api/db/queries/tickets.sql`.

### 3.7 Invoicing

**Automatic invoicing** prezintă integrarea cu furnizorul și **Invoice history**. În ordine:

1. Carduri **Oblio** și **SmartBill**; selectarea schimbă formularul local. Câmpuri email cont, token/secret și CUI. **Load series and VAT rates** validează datele cu furnizorul și deblochează selecția de serie și TVA. La editarea unei integrări, câmp gol pentru token înseamnă păstrarea secretului existent unde este aplicabil.
2. Comutatoare pentru emitere automată și email, plus SPV pentru Oblio. Pentru SmartBill, UI indică tratamentul separat al SPV. **Save and verify** verifică și salvează; **Disconnect** înlătură conexiunea după confirmare (dialogul browserului în Next, confirmarea clientului nativ în `Finance.tsx`).
3. Rezumat cu emise / în proces / necesită atenție și listă de documente cu eveniment, stare, serie și număr, acces la documentul de factură sau de rambursare. Când starea o permite, **Retry** reprogramează emiterea. Există loading, gol și eroare; Expo are retry distinct pentru setări și istoric, Next păstrează polarea facturilor la 10 s și semnalizează eșecul inițial cu toast.

Aceasta este integrarea fiscală a organizatorului pentru comenzile de bilete. **SPOTTR invoices** din Finance și factura unei promovări sunt documente emise de platformă. Surse: `dashboard/invoicing/page.tsx`, `dashboard/Finance.tsx`, `api/internal/invoicing/`.

### 3.8 Promotions

**Event promotion** are întâi formularul **Promotion settings**, apoi **Statistics by event**. Câmpuri și stări în ordine:

1. Eveniment propriu eligibil, din lista publicată cu final în viitor; mesaj dacă nu există opțiuni. Placement **Home banner** sau **Standard promotion** (identificatorul API `feed`), cu descriere.
2. Plan cu durată și preț, apoi data de început. Planurile API sunt o zi, joi–sâmbătă și o săptămână, pe fiecare placement. Pentru banner apare verificarea disponibilității, capacitatea și cazul epuizat. Planul și evenimentul pot face data indisponibilă.
3. Facturare reutilizată sau completată separat. Tip persoană/firmă și câmpurile aferente din checkout, cu opțiunea de salvare în cont. Loginul organizatorului și datele pentru plata facturată sunt contexte diferite.
4. Total și **Pay and promote**. Deschide Stripe Checkout. Prețul schimbat produce feedback și reîncarcă planurile. O pornire eșuată poate fi reluată cu aceeași cheie de idempotență. La întoarcere, UI reconciliază plata înainte de a afișa confirmarea.
5. Istoric/campanii după eveniment cu status, interval, sumă, impresii, clickuri, CTR și factură dacă există. În pending apar **Check payment** și, când serverul întoarce o sesiune continuabilă, **Continue payment**. Erorile de verificare și starea facturii cu probleme sunt distincte.

Practic, o campanie are un interval rezervat, iar checkoutul verifică suprapunerea pentru același eveniment și disponibilitatea bannerului. Sloturile banner sunt 5 în codul API. Prețurile implicite pot fi configurate pe server; aplicația afișează cotația API. Există endpointuri de livrare activă și înregistrare a impresiilor/clickurilor. În interfața actuală a campaniilor nu apare atribuirea cumpărărilor sau ROAS. Surse: `dashboard/promotions/page.tsx`, `dashboard/Promotions.tsx`, `dashboard/organizerFlow.ts`, `packages/app-core/src/promotions/`, `api/internal/promotions/promotions.go`.

### 3.9 Profile, Company, documente și Purchases

| Ecran | Structură, acțiuni și stări |
|---|---|
| **Profile** | Titlu și subtitlu, avatar editabil, nume și email, cardul firmei cu status aprobat/pending/respins/lipsă, apoi Public details (nume afișat, bio), Password and security (cerere de link pe email) și limbă. Web are și secțiune de solicitare a închiderii contului, cu email către suport. Numele are validare, salvarea actualizează sesiunea și afișează Saved, formularul păstrează datele la eșec. Cererea linkului afișează feedback de trimitere. Pentru companie, Next arată skeleton și starea lipsă; Expo arată retry când încărcarea eșuează. |
| **Company verification** | Titlu/explicație, CUI și denumire firmă, checkbox și linkul acordului, continuare condiționată. Pending afișează starea și reverificarea, approved afișează identitatea în locul formularului. Web intră din Profile sau Finance către Ticket validation; Expo are o secțiune dedicată. |
| **Organizer Agreement** | Document cu versiune, condiții și acceptare contextuală pentru contul eligibil, plus navigare spre firmă/Stripe. Dacă versiunea contului e veche, se poate accepta versiunea curentă și actualiza statusul. Citirea este disponibilă și fără cont. |
| **How Stripe Connect works** | Material public cu pași pentru verificarea firmei, Connect, vânzări/încasări, responsabilități și link la acord. Nu inițiază plata prin simpla deschidere. |
| **My purchases** | Titlu, explicație și taburile **Tickets** și **Orders**, cu număr. Tickets prezintă evenimentul, tipul, data/locul și starea Active/Used/Expired; apăsarea deschide viewerul de bilet/QR. Orders arată evenimentul și ID-ul, suma, momentul, starea și eventual rambursarea, inclusiv pentru comenzi fără factură. Are loading, eroare cu retry și mesaje goale distincte pe taburi. |

Surse Next: `dashboard/profile/page.tsx`, `dashboard/purchases/page.tsx`, `src/app/organizers/`, `src/components/profile/` și `src/components/tickets/TicketPreview.tsx`. Surse Expo: `dashboard/DashboardAccount.tsx`, `DashboardCompany.tsx`, `OrganizerDocuments.tsx`, `src/profile/TicketSheet.tsx`.

## 4. Fluxurile principale cap-coadă

| Flux și nivel | Pornire → rezultat → revenire | Reguli și ce se păstrează |
|---|---|---|
| **Activare organizator** · cont | Profile/Finance → verificarea firmei → CUI, nume și acord → cerere pending → aprobare/respingere administrativă → starea apare la reverificare. | Automatizarea ANAF/ICA este dezactivată în handlerul curent. Statusul persistă pe cont. Acordul are versiune separată și poate fi reacceptat. |
| **Stripe Connect** · cont | Finance → Connect/Continue → onboarding Stripe → revenire în Finance → refresh/status → Open Stripe dashboard când este eligibil. | Aprobarea firmei, versiunea acordului și capabilitățile Stripe sunt condiții distincte. Backendul cere cont direct și charges/payouts active pentru bilete plătite. Redirectul declanșează verificarea, iar confirmarea vine din statusul API. Deconectarea cere confirmare. |
| **Creare/publicare** · eveniment | New event → trei pași → Save draft / Schedule event / Publish event → Events → redeschidere pentru editare. | Salvarea draftului face POST de creare; browserul nu are autosave durabil al formularului incomplet. Programarea salvează `publishAt` și workerul publică/expiră evenimentele. API verifică firma inclusiv la creare draft, intervalele și locația. |
| **Editare și tipuri de bilete** · eveniment | Events → editor → Details / Lineup / Tickets → Save changes → Events. Se poate porni o copie dintr-o ediție închisă. | Ticketing intern (gratuit/plătit) sau URL extern. API verifică tipurile de bilete și stocul aflat deja în uz. Conversia către extern este refuzată dacă există tipuri, comenzi, invitații sau coduri SPOTTR. Datele deja vândute și anularea au protecții suplimentare. |
| **Invitații, coduri, anunțuri** · eveniment | Editor → Manage → drawer/zonă → formular → listă actualizată. Invitații cu QR/PDF/share, coduri dezactivate la nevoie, anunțuri publicate și șterse. | Tipul de bilet și fereastra de acces se aplică invitațiilor. Codurile și publicarea anunțurilor sunt operații distincte. API limitează anunțurile la evenimente publicate/nefinalizate și la 3 active. |
| **Anulare și rambursări** · eveniment + administrare | Manage → cerere cu motiv (minimum 10 caractere în web) și URL justificativ opțional → pending → administrație SPOTTR → procesare → status/alertă în Finance → verificare Stripe dacă e necesar. | Anularea blochează editarea în statusurile relevante și poate declanșa rambursări. Ștergerea evenimentului are reguli separate pentru bilete/comenzi, promovări și istoric de garderobă. |
| **Vânzări și participanți** · cont/eveniment | Dashboard arată sold/scanned → Events arată agregate și interes → Finance arată sume și activitate → Ticket validation arată istoricul operațional. | Nu am găsit în dashboard un registru nominal al tuturor cumpărătorilor sau un tabel al tuturor comenzilor vânzătorului. Lista nominală de acces vede scanările permise. Orders din Purchases aparține utilizatorului în rol de cumpărător. |
| **Validare și echipă** · eveniment | Ticket validation → alege eveniment → Scan/manual/cameră. Managerul poate adăuga conturi sau emite Quick access, apoi verifica/revoca accesul. | Acces de cont sau token de poartă pe eveniment. Pentru offline, pregătește pachetul online → validează cu jurnal local → sincronizează la revenirea conexiunii → afișează rezultat reconciliat. Pachetul și jurnalul sunt separate pe actor și eveniment. |
| **Garderobă** · eveniment | Cloakroom → selectează eveniment → Receive → rezervă loc compatibil → confirmă → Pickup/Unclaimed → verifică istoricul. | Separare între personal și cumpărător, cod/QR de cont, consimțământul cumpărătorului în traseul dedicat, stări rezervat/depozitat și retur parțial. Echipa de garderobă are reguli distincte. |
| **Cumpărare promovare** · cont + eveniment | Promotions → eveniment, placement, plan, dată, facturare → Stripe Checkout → revine → verifică plata și citește status/statistici. | Plata are cheie de idempotență și poate avea sesiune pending reutilizabilă. Capacitatea și prețul sunt autoritative pe server. Campania și factura sunt păstrate la revenire; introducerea nesalvată din formular poate fi pierdută la părăsirea ecranului. |
| **Facturare automată** · cont + comandă | Invoicing → Oblio/SmartBill → email, secret, CUI → nomenclator → serie/TVA → Save and verify → emitere după confirmarea plății → istoric/retry. | CUI apare și în verificarea firmei; denumirea și adresa fiscală pot apărea din nou la plata promovării. TVA-ul biletelor SPOTTR se configurează în editor, iar furnizorul are propriul nomenclator. Configurația salvată rămâne la revenire. |
| **Setări și achiziții personale** · cont | Profile → avatar/nume/bio/securitate/limbă; Purchases → Tickets/Orders → viewer de bilet. | Actualizarea profilului se reflectă în sesiune și profilul public. Istoricul cumpărătorului și încasările de organizator au surse și scări diferite. |

## 5. Componentele și designul actual

| Familie | Next.js | React Native / Expo Web | Unde se vede și ce este partajat |
|---|---|---|---|
| Shell, nav, header | `dashboard/layout.tsx`, `DashboardSidebar.tsx`, `DashboardSliderMenu.tsx`. Linkuri App Router, Framer Motion pentru indicator, drag și unele drawere. `app-page-spacing`/gutter din `src/app/globals.css`. | `DashboardNavigation.tsx`, `DashboardScreen.tsx`, `FormScrollView`, Safe Area și Animated pentru indicator/navigație. Route stack și navbar separat, folosit și în aplicația de participanți. | Shelluri similare vizual, compuneri distincte. Ordinea mobilă și intrarea în profil diferă. |
| Titluri, suprafețe, carduri | `PageHeader`, `Surface`, `Badge` în `src/components/ui`; multe pagini au header/carduri scrise local în Tailwind. | `dashboard/common.tsx` compune `ui/Surface` și `PageHeader`; `managementUi.tsx` pentru stilurile operaționale. Unele carduri au geometrie locală. | Overview are banner cu gradient întunecat și badge-uri, Finance are carduri de valori. Statusurile folosesc combinații roz/verde/chihlimbar/roșu, text și iconuri; cifrele apar în carduri, rânduri și bare de inventar. |
| Acțiuni și feedback | `ActionButton`, `ActionLink`, `IconButton` din `src/components/ui`, plus butoane Tailwind locale. Sonner pentru toasturi, `RequestFeedback` / `loading.tsx` pentru erori și skeleton. | `ui/ActionButton.tsx`, `dashboard/common.tsx` și `ui/common.tsx`. `useAction` gestionează busy, blocarea dublului tap, feedback și invalidare. Variantele compatibile compun Glass/Accent Pressable, cu fallback. | Primitivele comune au consumatori din afara dashboardului. Acțiunile din scanner au feedback optic/audio separat. |
| Formulare și selectoare | `Field`, `ThemedSelect`, `features/events/form/DateTimePicker.tsx`, `EventDetailsSection`, `TicketTypesSection`, React Hook Form și Zod pentru editorul de evenimente. Invoicing are și controale locale. | `FormInput`, `Field`, `DashboardDropdown`, `DateTimeField`, `EventDatePopover.ios.tsx`, `EditorControls`. Validarea editorului în `data.ts`; fallback/selector nativ Android în funcție de platformă. | Datele sunt editate local și serializate ISO. Locurile și artiștii se aleg din căutări dedicate, cu stări încărcare, fără rezultate și fallback. Filtrul Events, tabs Purchases și tabs Cloakroom au implementări proprii. |
| Overlay și confirmări | `ModalFrame` / `ModalHeader`, `ManagementDrawer` (side), `TicketPreview` și `DrawerContent` (Vaul), plus istoric scanner în `motion.aside`. Invoicing folosește confirmare de browser pentru deconectare. | `ui/AppModal.tsx`, `AppSheet.tsx` cu Gorhom/Reanimated, `ManagementPanel.tsx` pe lateral, picker/popover iOS, viewerul QR și modala camerei. | Griul de sheet partajat este tokenul `profilePanel` (#1c1c1e). Componentele vechi de overlay precum istoricul scanării web își definesc încă fundalul local. Viewerul biletului și materialele de interfață sunt reutilizate de cumpărători. |
| Liste și responsive | Listă de carduri Events, tabel Finance pe desktop, liste per acțiune, campanii, facturi. Sidebar 768, layout obișnuit max 1024, editor 768, numeroase coloane/stackuri condiționate de `sm`/`md`/`lg`. | Lățimi logice 640/768/1024, lățime maximă 1024 standard și 768 editor/document, 672 Company. Gutter 20 pe ecran îngust și uzual 32 la lățime mare. Scannerul și garderoba au scrolluri proprii. | Finance schimbă coloanele metricilor la 640 și 1024. Invitațiile, codurile și promoțiile lucrează cu liste/carduri. Pentru Viewport și tastatură, web folosește hookuri de layout, native folosește Safe Area și adaptoare de scroll/modal. |

Culorile și formele documentate în `packages/design-system/tokens.json` și `docs/design-system.md` sunt fundal #000, suprafață #101012, gri Profile #1c1c1e, accent #ff0044, acțiune principală #d9003a, text #f6f6f4 și metadate #a1a1aa. Raze de referință 12/16/20 și pilulă, spațiere 4/8/12/16/24/32, controale 40/44/52. Inter este fontul folosit în UI. Dashboardul conține și valori locale, de exemplu rânduri compacte de 36 px în banda de navigație, borduri albe cu opacitate mică și carduri Tailwind cu raze diferite. Fontul, primitivele, tema și viewerul biletului au impact în restul aplicației.

## 6. Date, API și integrări

Metodele și rutele sunt legate în `api/internal/router/router.go` și `api/cmd/app.go`. Webul apelează API predominant prin `apps/pulse-app/src/core/DataProvider.ts` și hookuri locale; Expo folosește `dashboard/data.ts`, `dashboard/common.tsx`, `scanner/data.ts` și clienții pe cont. Tipurile răspunsurilor vin din `packages/api-client`. Tabelul descrie utilizarea curentă și deciziile luate la client.

| Zonă | Citiri și mutații | Proprietate, filtrare, actualizare |
|---|---|---|
| Cont, firmă, acord | `GET/PUT /users/me`, `POST /users/me/avatar`, `POST /auth/forgot-password`, `GET /dashboard/organizer/profile/{id}`, `POST /dashboard/organizer/profile` și `/dashboard/organizer/agreement`. | Token de sesiune, profil propriu, acord în versiune explicită. Crearea profilului firmei este pending până la review admin. Logoutul și schimbarea contului schimbă proprietarul cache-urilor. |
| Dashboard / Events | `GET /dashboard/events`, `GET /dashboard/events/{id}`, `POST /dashboard/events`, `POST /dashboard/events/{id}`, `DELETE /dashboard/events/{id}`. | API returnează evenimentele proprii cu agregate, tipuri de bilete și artiști. Căutare/filtrare/sortare în client. Overview actualizează lista la 15 s când e vizibil; editorul și listele își reîncarcă datele/invalidează cache-ul după acțiuni relevante. |
| Editor, locuri, artiști, media | `GET /dashboard/places/autocomplete`, `GET /dashboard/places/details`, `GET /spotify/search`, `POST /dashboard/uploads/event-banner`. Tipurile de bilete se salvează în payloadul editorului; ruta separată `POST /dashboard/events/{id}/ticket-types` există și în API. | Next are și integrare Google Maps Places în browser. Expo apelează proxy-ul de Places. Spotify depinde de configurare, adăugarea manuală rămâne posibilă. Media are reguli de proprietate și procesare. |
| Manage / anulare | Pe `/dashboard/events/{id}`: `GET/POST /invitations`, `DELETE /invitations/{invitationId}` și `/permanent`; `GET/POST /promo-codes`, `DELETE /promo-codes/{promoId}`; `GET/POST /updates`, `DELETE /updates/{updateId}`; `GET/POST /cancellation-request`. Upload separat `POST /dashboard/uploads/organizer-update`. | Ownership în API. Contoarele, loturile și statusurile vin din server, cu grouping în client. Anularea și emiterea actualizărilor au restricții de stare. Admin are flux de review separat. |
| Scanner / acces | Pe `/dashboard/ticket-validation`: `GET /events`; sub `/events/{id}`, `GET /my-scans`, `GET /scans`, `GET/POST /staff`, `DELETE /staff/{userId}`, `GET/POST /quick-access`, `DELETE /quick-access/{accessId}`, `POST /tickets/validate`, `/offline-snapshot` și `/offline-sync`. Pentru Quick access standalone, `POST /ticket-validation/quick-access/session` și `POST /ticket-validation/quick-access/validate`. | Verificare de acces pe eveniment și actor. Istoricul paginat modern acceptă scope/cursor (30 implicit, maxim 100). Next are drawer pentru propriul istoric. Expo actualizează lista scannerului la 15 s în prim-plan, citește pachetele locale și sincronizează la reconectare. |
| Garderobă | `GET /wardrobe/events`, `GET /wardrobe/events/{eventId}`, `GET /wardrobe/events/{eventId}/deposits/{depositId}`, `POST /wardrobe/events/{eventId}/commands`, `GET /wardrobe/mine`, `POST /wardrobe/mine/{depositId}/confirm`. | Operații de business (rezervă, stochează, mută, cere retur, returnează, recuperează), zone, staff și audit. Răspuns cu filtre/sortare în API pentru listările paginate și afișare condiționată local. Refresh periodic și după comenzi. |
| Finance / Stripe | `GET /dashboard/finance`, `/finance/invoices`, `/finance/refunds-attention` sub `/dashboard`, `POST /dashboard/finance/refunds-attention/{id}/reconcile`; sub `/dashboard/stripe`, `GET /status`, `POST /account-link` și `/login-link`, `DELETE /account`. | Finance descarcă totaluri pe eveniment și paginează local. Starea actuală a Stripe se actualizează la acțiune/întoarcere. Linkul extern are durată/semnificație controlată de Stripe. Rambursările sunt confirmate din surse Stripe și ledger/API. |
| Invoicing | Sub `/dashboard/invoicing`: `GET/PUT/DELETE /settings`, `POST /options`, `GET /invoices`, `POST /invoices/{id}/retry`. | Serviciu de furnizor, secret criptat în stocare, worker pentru emitere și retry. Next actualizează istoricul la 10 s; Expo folosește polling la 10 s pentru setări și istoric. Ecranul de facturare nu dovedește că un operator este conectat într-un mediu anume. |
| Promotions | Sub `/dashboard/promotions`: `GET /plans`, `GET /availability`, `GET` listă pe ruta de bază, `POST /checkout`, `POST /{id}/reconcile`. `GET/PUT /users/me/billing-details` pentru datele de facturare. `GET /promotions/active` și `POST /promotions/{id}/track` pentru livrare și metrici. | Stripe Checkout și webhook, tranziții asincrone și rezervări temporare. Polling campanii 15 s în ambele. Prețurile, disponibilitatea și statisticile vin de la server. Descoperirea/livrarea publică are filtrare locală/contextuală în consumatori. |
| Purchases | `GET /users/me/tickets`, `GET /users/me/orders`. | Date vizibile pentru propriul cont. Next grupează citirile cu `Promise.all` și reîmprospătează la 10 s; Expo are query-uri separate pentru bilete și ordine. Listele afișate sunt filtrate local conform regulilor comune de stare. |

### Ce măsoară statisticile

| Indicator | Interpretare conform codului |
|---|---|
| Sold și Scanned pe Overview | Bilete emise din comenzi completed, respectiv subsetul validat. Query-ul returnează și totalul de check-in din altă tabelă, pe care cardul nu îl folosește drept Sold/Scanned. Numărătorile sunt pe acel eveniment, fără interval selectabil. |
| Tickets, Revenue, Going și Estimated în Events | Sold din statistica autoritativă, cu fallback local în lista Events dacă statistica lipsește. Revenue din cantități × preț unitar pentru comenzile completed. Going afișat folosește bilete + RSVP manual fără dublarea deținătorilor. Estimarea adaugă aproximativ 15–20% din cei interesați, cu rotunjire în client. |
| Finance | Sume pe durata disponibilă a evenimentelor proprii. Folosește completed pentru sume/clienți și înregistrează separat comisioane rămase pentru unele rambursări. Payout-ul afișat este estimativ înaintea fee-urilor Stripe. |
| Promotions | Impresii, clickuri și CTR per campanie. Facturile și rambursările campaniei au stări separate. |
| Invoicing | Numerele emise/în proces/necesită atenție sunt calculate din documentele primite și includ indicatorii de stare ai documentelor de rambursare. |
| Cloakroom / Scan | Ocuparea, numărul de obiecte, cele nerevendicate și istoricul țin de eveniment. Scanările nesincronizate sunt din jurnalul local până la reconciliere. |

### Condiții și funcții fără traseu propriu

- Condiții care schimbă UI: rolul, firma verificată, versiunea acordului, starea Connect, canManage/canRecover, statusul și ora evenimentului, ticketing intern/extern, conectivitatea, existența pachetului offline, prețul și disponibilitatea promoției, furnizorul de facturare și datele efective returnate.
- Configurabile prin mediu: secretele/cheile Stripe și webhook, OAuth Spotify/Google Places, transportul media, criptarea și setările furnizorilor de facturare, prețurile promovărilor și URL-urile de revenire. În integrarea existentă, alertele/publicarea programată, reconcilierea plăților, expirările, facturarea și push-ul au lucrători separați. Nu am identificat în shell un flag care să comute întregul dashboard.
- Zona laterală mobilă Next este implementată și ascunsă. Endpointul de creare separată a tipului de bilet nu are o pagină principală proprie; editorul trimite tipurile odată cu evenimentul. Admin, landingurile acord/Stripe, preview-urile de bilet și pagina Quick scanner sunt intrări contextuale. Admin Style Guide este pentru controalele de UI, în workspace-ul admin.
- În sursele citite nu apare o pagină de analiză avansată cu grafice, selecție de perioadă, registru general de participanți, management generic de organizații sau atribuirea vânzărilor unei campanii. Endpointurile de participanți din aplicația publică sunt distincte de dashboardul organizatorului.
- Listele din dashboard au surse reale de API. Skeletonurile, inițialele avatarului, contoarele ascunse sau setate la zero când datele lipsesc și fallbackurile de selecție sunt cod de prezentare. Fixture-urile menționate în verificări sunt exclusiv în instrumentele locale de test.

## 7. Probleme, necunoscute și verificări necesare

### Observat efectiv în browser

- **Navigație și lățimi.** În Chrome, Expo Web și Next arată sidebar de la 768 px. Pe mobil și tabletă îngustă, accesul la secțiunile din capătul benzii cere parcurgerea orizontală. Pe lead-ul Next am observat Profile, Finance, Invoicing, Purchases, Events și Ticket validation prin rute directe; contul sintetic cu atribuție de validator a avut meniul fără Finance. Testul Expo a verificat inclusiv filtrele, accesul la tab cu tastatura și drag în banda de taburi.
- **Formulare și schimbări de context.** Expo Web a redat wizardul în trei pași, editorul cu cele patru file și navigarea la câmpurile invalide. Un răspuns API simulat trimis după două apăsări rapide a confirmat un singur submit. Testele au arătat că formularul de profil păstrează textul la eroare, iar verificarea firmei pornește după acceptarea acordului.
- **Fricțiune de configurare.** În fluxul Company testat, după completarea informațiilor și acceptarea acordului apare starea pending și o acțiune separată de reverificare. În Next Promotions, revenirea cu parametru de succes a afișat în continuare pending dacă acela era statusul răspunsului; verificarea ulterioară a actualizat campania. Este important ca semnalele vizuale ale acestor stări să rămână distincte.
- **Scanner și garderobă.** În Expo Web s-au verificat alegerea evenimentului, pachetul offline cu retry, pierderea conexiunii cu camera simulată deschisă, validarea și detectarea dublurilor, repornirea aplicației și reconcilierea la reconectare. Suita garderobei a verificat selecția explicită, fluxul de intrare și alocare, permisiunile staff, QR-ul simulat, returnarea parțială, obiectele nerevendicate și aprobarea cumpărătorului.

### Susținut de cod

| Observație | Dovadă și impact |
|---|---|
| Organizarea diferă în funcție de client și de intrare | La intrarea prin Profile, Next duce în Profile, Expo în Overview pentru organizator. Ordinea Cloakroom/Events se inversează în taburile mobile, chiar dacă sidebarul seamănă. Company are pagină proprie în Expo și loc în scanner pe Next. |
| Erorile pot arăta ca o listă goală | Overview Next nu consumă `eventsError`. `PromoCodeManager.tsx` transformă eroarea de listare în `[]`. `EventCancellationManager.tsx` ignoră eroarea citirii inițiale, iar profilul firmei pe web poate afișa lipsă când citirea a eșuat. Expo prezintă mai multe dintre aceste erori distinct, cu retry. |
| Ruta veche a editorului depinde de parametru | Aliasul `/dashboard/events/edit` montează editorul cu `loading=true`. Efectul de încărcare revine înainte de fetch dacă lipsește ID-ul, deci accesul direct la alias fără `eventId` nu are cale de ieșire din loading în componentă. |
| Unele denumiri ascund destinația | **Back to dashboard** din create/edit leagă la lista Events. **Set up and verify your company** din Profile web duce la Ticket validation. **Purchases** și **Finance** folosesc atât date financiare, cât și identități diferite ale aceluiași cont. |
| Confirmările și erorile au implementări diferite | Invoicing Next folosește confirmare de browser, iar Expo o confirmare din aplicație; istoricul web are propriul drawer și fundal. Unele butoane de management folosesc implementări locale în locul primitivei comune. |
| Rezultatele vânzărilor pot părea redundante | Overview, Events și Finance măsoară lucruri apropiate cu formule și filtre diferite. Lista Events poate aproxima stocul/vânzările când statistica nu vine; cardul mare ascunde numărătorile necunoscute. Un singur număr reafișat peste tot ar pierde sensul fiecărui indicator. |
| O parte din informația fiscală se repetă | CUI și firmă apar la verificare, CUI/email la integrarea operatorului fiscal, iar checkoutul de promovare întreabă despre emiterea facturii. Acordul și onboardingul Stripe pot solicita date despre aceeași companie în contexte diferite. |
| Explicația publică despre Stripe și condiția de vânzare folosesc termeni diferiți | Textul englezesc `stripeConnect.organizerResponsibilityText` încă menționează „destination-charge flow”. `api/internal/organizer/eligibility.go` cere `stripe_charge_type=direct` ca parte din eligibilitatea vânzării. Sunt două afirmații distincte din checkoutul auditat; explicația publică cere reconciliere cu fluxul operațional și contractul. |

### De reprodus cu sesiuni și integrări reale

- Momentul în care un operator își pierde accesul în timp ce are o sesiune/scanări offline. API și ecranele tratează refuzurile și cache-ul, iar scenariul complet cu revocare pe server și două dispozitive are nevoie de probă distinctă.
- Ergonomia ecranelor compacte pe iOS/Android, la font mărit și tastatură ridicată. Browserul a verificat breakpointuri și unele dimensiuni ale camerei; `DateTimeField`, popoverele native, permisiunile camerei, vibrația și gesturile au alte implementări pe telefon.
- Revenirea reală din Stripe Connect sau Stripe Checkout în Expo/iOS/Android, inclusiv anulare/retry, plată procesată ulterior și verificarea capturii/webhookului.
- Controlul de calendar și preț pentru o campanie care intersectează schimbarea orei și evenimente la limită, precum și comportamentul operațional la anulare/reprogramare. Regula de livrare și statusurile se pot audita din cod; efectele efective pe rezervări, factură și rambursare necesită flux integrat.
- Volume reale în Finance, scanner și garderobă, cu latență, istorice lungi, cereri simultane și sortarea/paginarea reale.
- Serii și cote TVA în Oblio/SmartBill, documente emise, distribuția pe email/SPV, note de credit și reconcilierea în Stripe. Configurarea și payloadurile sunt auditabile; documentele și timpii furnizorilor nu au fost măsurate.

### Verificări executate pentru acest audit

| Mediu | Executat și rezultat |
|---|---|
| Checkout local | Inventariate rutele Next, deep-linkurile React Native, navigația/rolurile, fișierele de pagină, query-urile, fluxurile și endpointurile API. Citit SQL-ul care susține metricile Events/Finance și codul de eligibilitate. |
| Expo Web, export local din checkout | `browser-dashboard-parity.cjs` a trecut pentru shell pe desktop/mobil, Overview cu eveniment live și contoare, filtre/deep linkuri, Finance, Invoicing, profil, wizard de creare și compoziția editorului Manage. Toate apelurile de business simulate. |
| Expo Web, cont și operațiuni | `browser-company.cjs`, `browser-dashboard-account.cjs` și `browser-wardrobe.cjs` au trecut. `browser-scanner.cjs` s-a oprit inițial la selecția orașului din Home; aceeași suită a trecut cu orașul preselectat în fixture. Camera, accesul de rețea și validate/sync au fost simulate. |
| Next.js, preview local | Verificate în Chrome rutele Dashboard, Events, Finance, Invoicing, Purchases, Profile și Ticket validation, lățimile 390/768/1100 și meniul validatorului, toate cu fixture. A trecut și `browser-wardrobe.cjs` în modul Next, pe ruta standalone. S-au verificat în Promotions revenirea, starea pending, confirmarea, blocarea dublului click, cheia de retry și cazul campaniei străine. Ultima parte a scriptului complet a eșuat pe Home, la afișarea evenimentului promovat în prezența selectorului de oraș. Aserțiunile aferente dashboardului, reluate separat, au trecut. Livrarea promoției în Home rămâne neconfirmată în testul acesta. |
| Integrări și dispozitive | Audit sursă și UI local. Confirmarea plăților, crearea și publicarea reală, trimiterea documentelor, conturile reale, webhookurile și redarea pe dispozitive fizice rămân de verificat. |

## 8. Dependențe importante pentru redesign

| Zonă de dependență | Ce trebuie luat în calcul când se schimbă structura |
|---|---|
| Rute, contexte și back stack | Aliasurile de edit, linkingul React Navigation, Profile ca intrare în workspace, navigația publică, linkurile către documente, revenirea Stripe și path-urile păstrate la login. ID-ul evenimentului, filtrul și sursa de acces au efecte diferite. |
| Permisiuni și limite | Separarea organizer/admin, validator, Quick access și staff garderobă. Ownership rămâne delimitat pe server. Verificarea firmei, acordul și capabilitățile Stripe sunt stări independente. |
| Eveniment per etapă | Păstrarea datelor între pașii wizardului, validare către câmpul vizibil, claritatea draft/published/scheduled, lock pentru finalizat/anulat, regulile biletelor externe și protejarea stocului ori a comenzilor existente. Manage operează cu date care se actualizează separat de formular. |
| Operațiuni la poartă | Acces rapid, cameră, răspuns vizual/audio, event binding, tokenuri temporare și jurnal offline. Un ecran de istoric folosește date sensibile în funcție de acces. Garderoba lucrează cu rezervări și comenzi care au efecte tranzacționale. |
| Plăți și documente | Finance estimează încasări, Connect furnizează detaliile reale de settlement, Invoicing emite pentru cumpărători, SPOTTR emite documente de comision și de promovare. Stările pending, refund, eroare și reîncercare sunt asincrone. Idempotența și revenirea de la furnizor trebuie să rămână verificabile. |
| Refolosire UI și date | Temă, i18n, viewerul QR, FormInput/ActionButton, navigația publică, safe area, închiderea overlay-urilor, ancorele de focus, șabloanele de feedback. Modificările în primitivele comune afectează și ecranele de participanți. |

### Filmări utile înainte de decizia de design

1. **Intrare după login și prin Profile**, atât ca organizator, cât și ca validator, pe web desktop și pe telefon. Include tranziția între taburi, deschiderea unui eveniment, breadcrumbul și Back.
2. **Creare și editare de eveniment**, cu tastatura, calendarul, selecția locației și trecerea între bilete SPOTTR și externe. Include un draft, un eveniment publicat și unul închis sau aflat în anulare.
3. **Manage și scanner**, cu un lot de invitații/PDF, o intrare Quick access, camera și istoricul; apoi pierdere de conexiune, vizualizarea scanărilor pending și reconectare.
4. **Cloakroom de ambele părți**, de la selecția evenimentului și scanarea persoanei la confirmarea clientului, retur parțial și colectarea obiectelor nerevendicate.
5. **Finance, Invoicing și Promotions**, cu firmă pending/aprobată, retur Connect, o emitere eșuată și retry, banner fără slot și promovare cu plată pending. Un set de date sintetice ajunge pentru a filma UI fără a expune informații personale sau fiscale.
