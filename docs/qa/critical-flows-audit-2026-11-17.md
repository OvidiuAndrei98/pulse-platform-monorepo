# Audit local al fluxurilor critice — 17 noiembrie 2026

## Rezultat și limite

Am executat verificări de backend pe PostgreSQL local, teste unitare și trasee
în browser pentru Next.js și React Native Web. Am reparat un defect demonstrat
în Feed și teste cu fixture-uri care nu mai reprezentau implementarea actuală.

Acesta este un audit al scenariilor de mai jos, nu o certificare că fiecare
funcție a aplicației este lipsită de buguri. Nu am făcut deploy, migrări pe
serverul real, plăți reale sau modificări ale navbarului/Search-ului Discover.
Utilizatorul a retras sesizarea despre plata de pe iPhone: a confirmat că merge.
Nu am modificat integrarea Stripe pe baza acelei sesizări.

## Mediu și dovezi

- Cluster PostgreSQL nou, separat, pe `127.0.0.1:55440`; toate cele 82 de migrări
  existente aplicate înaintea testelor. Baze dedicate pentru securitate,
  ticketing, push și diagnostics. Nu am folosit baza simulatorului utilizatorului.
- Next.js de QA pe portul 8085. React Native Web verificat din exportul local
  `apps/spottr-native/artifacts/critical-web-export`, care include codul curent al
  interfeței; exportul fusese refăcut la verificarea hărții din aceeași zi.
- În testele de browser, răspunsurile API și camera sunt fixture-uri controlate.
  Testele de backend folosesc PostgreSQL real și substituie serviciile externe.
  Acestea sunt două niveluri de verificare, nu un checkout real Stripe complet.
- Jurnale locale: `api/.tmp/critical-flows-20261117/`. Directorul este ignorat de
  Git; configurația privată a bazei nu trebuie publicată. Raportul nu conține
  parole, tokenuri, DSN-uri sau date din conturi reale.
- La final am oprit numai serverele de QA create pentru acest audit (8085 și
  55440). Sesiunile utilizatorului de pe 8081/8084, simulatorul 8090/8091 și
  PostgreSQL-ul lui de pe 55437 au rămas active.

## Defect de produs demonstrat și reparat

### Feed: aceeași persoană apărea de două ori la același eveniment

Testul de integrare `TestFriendsFeedRespectsVisibilityFriendshipEventAndRefunds`
a returnat atât `friend_ticket`, cât și `friend_going` pentru același prieten și
același eveniment după cumpărare. Cauza demonstrată: ramura RSVP din
`ListSocialFeed` nu excludea participarea deja reprezentată de un bilet eligibil.

Corecția din `api/db/queries/social.sql`:

- Biletul eligibil înlocuiește RSVP-ul numai pentru aceeași persoană și același
  eveniment. Alte evenimente și alte persoane nu sunt deduplicate global.
- O comandă neconfirmată, rambursată parțial sau aflată în verificare nu ascunde
  RSVP-ul. Se păstrează filtrele de confidențialitate, prietenie și publicare.
- Este verificată și concordanța dintre evenimentul comenzii și al biletului.
- `api/db/generated/social.sql.go` a fost regenerat cu sqlc 1.31.1.

Testul a fost extins cu eveniment independent, comandă pending și verificare de
rambursare. Pachetele complete `events` și `users` au trecut după corecții.

## Teste reparate, fără schimbarea comportamentului produsului

1. Două teste de ștergere a contului foloseau o schemă minimală fără
   `ticket_transfers`, deși endpointul curăță invitațiile adresate emailului
   contului. Am completat fixture-ul și verificat că invitațiile altor persoane
   rămân. Nu era demonstrat un defect al endpointului pe schema actuală.
2. Am adăugat `TestDeleteAccountOnMigratedSchemaKeepsFiscalHistoryAndOtherTickets`
   pe schema complet migrată: contul și biletele lui se șterg, comanda fiscală se
   păstrează desprinsă de cont, biletul expeditorului rămâne, iar recrearea unui
   cont cu același email nu recuperează comenzile contului șters.
3. Cele șapte teste Native de recuperare a checkoutului încărcau accidental
   configurația simulatorului în VM-ul izolat. Am declarat explicit adaptorul
   nesimulat în fixture; toate cele șapte au trecut la reluare.
4. Testele de browser foloseau controale eliminate: radio pentru alegerea
   biletului în Next și switch Active/History în profilul Native. Le-am adaptat
   la selectorul actual de cantitate și accesul separat la comenzi. Am corectat
   și selecția tabului Orders și verificarea DOM în timpul navigării. Nu am
   eliminat aserțiunile despre totaluri, plăți abandonate sau facturi.

## Verificări executate

### Backend cu PostgreSQL

Rulare fără cache de rezultate (`-count=1`), pachete executate secvențial pentru
a nu suprapune fixture-urile. Numerele de mai jos includ teste și subteste;
nu reprezintă numărul de utilizatori sau certificări ale serviciilor externe.

| Pachete / nivel | Rezultat |
| --- | --- |
| `payments`, `tickets`, `invoicing` | 307 teste/subteste trecute, 0 sărite |
| `auth`, `organizer`, `outings`, `wardrobe`, `notifications`, `promotions`, `abuse`, `diagnostics` | Pachetele au trecut în rularea extinsă |
| `events`, `users` | Inițial trei eșecuri investigate mai sus; ambele pachete complete au trecut la reluare după corecții și noul test |
| Fixture browser Friends | Un test sărit intenționat: serverul de fixture cu pornire explicită; nu este o verificare funcțională executată |

Scenarii acoperite de aceste teste:

- Pregătirea checkoutului nu produce o tranzacție vizibilă înaintea dovezii de
  trimitere a plății; tentativele abandonate nu emit bilete/facturi.
- Idempotency, 100 de revendicări concurente ale checkoutului, confirmare versus
  anulare, webhookuri repetate și legarea contului Stripe/sumei de comandă.
- Eroare PostgreSQL injectată la emiterea celui de-al doilea bilet/notificării:
  rollback și recuperare prin worker, fără emitere dublă.
- Eligibilitatea facturării după confirmare și filtrele pentru plăți simulate.
- 100 de validări online concurente ale aceluiași bilet: o singură admitere;
  duplicate, drepturi pe eveniment, pachet offline expirat și sincronizare.
- Acces între conturi/roluri, resetarea parolei și confirmările necesare la
  ștergere; confidențialitate, proprietate și izolarea datelor.
- Grupuri permanente, invitații, contextul serii/orașului, voturi și identitatea
  mesajului sursă, precum și destinatarii biletelor.
- Garderobă, atribuirea/ridicarea, autorizarea operatorilor și reguli de retenție;
  promovări, facturare, notificări și raportarea erorilor.

### Teste JavaScript/TypeScript

| Suită | Rezultat efectiv |
| --- | --- |
| React Native, suită completă | 861 teste: 854 au trecut inițial; cele 7 eșuate aveau fixture-ul descris mai sus și au trecut toate la reluarea acelui fișier |
| Next.js, suită unitară completă | 136 trecute, 0 eșuate/sărite |
| `app-core`, suită completă | 229 trecute, 0 eșuate/sărite |
| Selecția Native pentru plăți și scanner | 123 trecute; se suprapune cu suita completă, nu se adună la ea |
| Arhitectură | 5 teste trecute; 760 fișiere sursă verificate, fără importuri între aplicații sau căi private de pachet |
| TypeScript | `tsc --noEmit --incremental false` trecut în `spottr-native` și `pulse-app` |
| Go | `go vet -p 1 ./internal/events ./internal/users` trecut |

Nu am reluat toate cele 861 de teste Native după corectarea fixture-ului; am
reluat cele șapte afectate. Jurnalele păstrează distinct cele două rezultate.

### Trasee reale de interfață, cu API/cameră simulate în browser

| Client | Parcurs verificat | Rezultat |
| --- | --- | --- |
| React Native Web | Checkout: cantități, promo, facturare, dublă apăsare, erori de pregătire, retur, callback invalid și confirmare de server | Trecut |
| React Native Web | Confirmare: reverificare limitată, întârzieri, offline, failed/refunded/missing, guest și reduced motion | Trecut |
| React Native Web | Scanner: autentificare organizator, retry pachet, pierdere conexiune cu camera deschisă, ghid pătrat la trei dimensiuni, duplicate, jurnal offline după redeschidere și sync | Trecut |
| React Native Web | Facturi/comenzi: checkout abandonat ascuns, tentative trimise vizibile, rambursare, gratuit, reîntoarcere și refresh la foreground | Trecut |
| Next.js | Scanner online, cod invalid/duplicat, pregătire offline, admitere durabilă și sync | Trecut |
| Next.js | Checkout: detalii facturare, 5% + 1,50 lei, dublă apăsare, redirect și succes doar după confirmarea API; pending/failed/refunded/missing fără succes fals | Trecut |
| Next.js | Facturi/comenzi și eligibilitate identice cu scenariile comune | Trecut |

Primele încercări Next au avut și probleme de infrastructură a testului
(procesul de QA oprit și compilare rece peste timeoutul CDP). După pornirea și
încălzirea rutei locale, parcursurile finale au trecut. Aceste încercări nu sunt
prezentate ca defecte demonstrate în interfața produsului.

## Rămâne de validat separat

- PaymentSheet real pe buildul iOS/Android, 3DS, Apple Pay/Google Pay, închiderea
  aplicației în timpul autentificării bancare și webhookuri Stripe de test reale.
- Camera și QR-ul fizic, restaurarea aplicației native, luminozitatea, gesturile
  și performanța pe telefon; testele de browser nu le certifică.
- Livrarea reală APNs/FCM, Oblio/SmartBill și email; backendul a fost testat cu
  substituții controlate pentru serviciile externe.
- Capacitatea AWS la trafic public. Concurența locală verifică invariabilele
  testate, nu capacitatea infrastructurii din producție.
- Detectorul Go `-race`: nu a fost rulat; mediul are CGO dezactivat și nu are
  compilatorul C necesar. Testele concurente PostgreSQL au fost totuși executate.

## Dependență de actualizat înainte de publicare

Verificarea registry/advisory a identificat Next.js 16.4.3 în intervalul afectat
de [GHSA-mfr8-8qww-v76h](https://github.com/advisories/GHSA-mfr8-8qww-v76h),
severitate moderată; versiunea corectată indicată este 16.4.5. Căutarea în
`apps/pulse-app/src` nu a găsit `unstable_cache` sau `use cache`, combinația
relevantă pentru scenariul descris. Nu am demonstrat exploatarea în Spottr.
Nu am executat upgrade automat și nu am schimbat lockfile-ul în acest audit.

## Următoarea verificare de acceptanță

Pe un build nativ actual, cu Stripe test din contul corect: o plată reușită, una
abandonată și una cu 3DS; apoi scanarea fizică a unui bilet pe două telefoane,
inclusiv offline → reconnect. Se compară rezultatul UI cu starea comenzii,
biletelor și jurnalului de scanare din mediul izolat. Acesta este pasul necesar
pentru validarea integrărilor native rămase, după auditul local de mai sus.

## Continuare: grupuri, conturi și garderobă

A doua rundă din aceeași zi a legat interfețele de handler-ele Go și de baza
PostgreSQL reală a auditului, prin fixture-ul explicit
`TestFriendsBrowserFixtureServer` pe loopback 8086. Testul care fusese sărit în
prima rulare a fost acum pornit intenționat. Autentificarea JWT/parola sunt
înlocuite de identități sintetice în acest fixture; verificările reale de
apartenență, coordonare, destinatari și tranzacțiile PostgreSQL rămân active.

Nu a fost folosit simulatorul utilizatorului. Bazele și sesiunile acestuia nu
au fost curățate. Metadata celor trei fișiere ale fixture-ului anterior a fost
restaurată după test. Fixture-ul API a trecut și curățarea propriilor date la
închidere. Preview-urile de QA 8083/8085 și clusterul 55440 au fost oprite;
sesiunile utilizatorului de pe 8081/8084, 8090/8091 și 55437 au rămas active.

### Parcursuri cu API real

| Client / test | Ce a trecut |
| --- | --- |
| Native Web — `browser-groups-ticket-api.cjs` | Distribuire → propunere în același mesaj → RSVP direct → selectarea destinatarilor → înscriere gratuită reală pentru sine/prieten → acceptare separată → bilet în portofelul destinatarului. Inclusiv un singur destinatar, eroare de rețea injectată și retry fără comandă dublă. 27 de verificări ale acestui traseu. |
| Native Web — `browser-groups-reference-api.cjs` | Identitatea, autorul și ora sursei se păstrează prin răspunsuri/retragere, retry, schimbarea evenimentului și datei. Două ieșiri pentru același eveniment rămân distincte. Paginare reală cu peste 50 de mesaje, refetch al referințelor vechi și acces la mesajele istorice fără dublare. 76 de verificări ale acestui traseu. |
| Next — `groups-16nov-real.browser.cjs` | Două identități de browser: distribuire de către membru, propunere de către creator, modificare/retragere RSVP, refetch/retry cu o singură referință, refuz real al schimbării destinației de către membru. Bilete gratuite pentru sine/prieten, acceptare, protecție pentru încă un bilet și păstrarea ancorei chatului la închiderea drawerului. |
| Next — `groups-16nov-paid-real.browser.cjs` | Traseul UI ajunge la endpointul real de pregătire a plății cu planul, runda, tipul și cantitatea corecte. Procesatorul este deliberat neconfigurat: răspuns 503, buton eliberat, fără bilet nou. |

Pregătirea/selectarea destinatarilor nu a creat comenzi în teste. Biletul
prietenului nu a apărut în portofelul său înaintea acceptării explicite.
Cumpărarea nu i-a modificat RSVP-ul. Schimbările de conversație nu au declanșat
endpointuri de cumpărare. Scenariile se suprapun; numerele nu trebuie adunate
ca acoperire independentă a funcțiilor aplicației.

Nu am parcurs o plată cu card prin Stripe în aceste teste: plata reușită a fost
verificată anterior cu răspunsuri de provider controlate, iar aici înscrierea
gratuită a folosit handlerul și emiterea reală din baza izolată.

### Alte verificări de interfață

Cu API și cameră simulate controlat, au trecut:

- Native Web: logout admin → login basic, eliminarea datelor private/rutelor
  vechi, păstrarea listei publice, History/Back și schimbări rapide de taburi.
- Native Web: notificări, accept/delete cu păstrarea doar a interacțiunilor
  corecte după reload, erori/retry, apăsări repetate și notificări sosite în
  timpul marcării ca citite.
- Admin pe Next și Native Web: acces pe rol, încărcarea secțiunilor la cerere,
  căutare POST, detalii, setări, erori și layout la 320px/desktop.
- Garderobă pe Next și Native Web: alegerea explicită a evenimentului, separarea
  organizator/operator/client, QR de cont prin cameră sintetică, alocare,
  predare, ridicare parțială, aprobare de client, neridicate în ordinea vechimii,
  recuperare asistată, revocarea sesiunii și layout responsive.

### Automatizări corectate în această rundă

- Cele două teste Next pentru grupuri folosesc acum `GROUPS_NEXT_URL`, cu
  implicit 8085, în loc să navigheze obligatoriu pe sesiunea utilizatorului 8084.
- Testul checkoutului din grup așteaptă geometria stabilă și hit-test-ul
  footerului, apoi verifică explicit pasul activ. Tastează prin CDP și verifică
  valorile introduse; simpla existență în DOM a unui input nu dovedește că pasul
  lui este deschis. Primele încercări nu au trecut și sunt păstrate separat în
  jurnal. Nu am schimbat logica sau validarea checkoutului pentru acest test.
- Testul garderobei a fost aliniat la textele actuale pentru unul/două obiecte
  neridicate, folosind sumarul dedicat. Au rămas aserțiunile pentru cantități,
  ordinea înregistrărilor, drepturi și predarea obiectelor.
- Cele trei scripturi modificate au trecut verificarea de sintaxă Node.

În backend au trecut încă 46 de teste/subteste, fără skip, pentru `interactions`,
`places`, `router`, `common` și `cache`. Pachetul `media` s-a compilat în aceeași
comandă, dar nu conține teste; nu reprezintă acoperire de test pentru încărcarea
fișierelor. Jurnal: `backend-extra.jsonl`.

Nu am găsit un nou defect de produs demonstrat în această a doua rundă. Nu am
schimbat designul, navbarul, animația Search, comisioanele sau integrarea Stripe.
Limitele despre hardware și servicii externe de mai sus rămân valabile.

## Revizia contractelor și a cererilor întrerupte

Am urmărit cererile de cumpărare, facturare și grup din cele două interfețe până
la contractul TypeSpec și handler-ele Go. Pentru emitere am verificat și
ordinea tranzacțiilor PostgreSQL, inclusiv când clientul pierde răspunsul.

- Checkoutul Next verifică sesiunea și instanța drawerului după răspunsul de
  plată, salvarea facturării sau reîncărcarea evenimentului după un conflict.
  O plată pregătită în sesiunea anterioară nu mai deschide Stripe în cea nouă.
  Apăsările succesive trimit o singură salvare a datelor de facturare.
- Next și Native folosesc aceeași regulă de retry. Pentru 408, 425, 429 și
  erori temporare se păstrează cheia aceleiași cereri. O selecție sau un
  payload diferit generează o cheie nouă.
- Store-ul comun al grupurilor verifică din nou sesiunea și accesul după
  reîncărcarea de la finalul unei operații. Astfel, o acțiune încheiată după
  logout sau după confirmarea pierderii accesului nu mai declanșează navigarea.
- Contractul checkoutului Expo Web declară `client: native_web` și
  `returnOrigin`, câmpuri folosite deja de interfață și validate de backend.
  Am regenerat OpenAPI și tipurile, iar Native verifică acum payloadul față
  de tipul rezultat la compilare.

Cele cinci teste noi pentru checkout au eșuat pe codul anterior și au trecut
cu modificările. Au trecut și cele două teste noi pentru grupuri, suitele
complete Next (141) și app-core (231), selecția Native (39), verificările
TypeScript și testul checkout/scanner în Chrome pentru Next cu răspunsuri
simulate. Testele PostgreSQL pentru rezervare, emitere gratuită, idempotency,
rollback și revenirea după checkout au trecut. Jurnalele rundei au prefixul
`contract-` în directorul local al auditului.

În backend, cheia cererii se leagă de comandă în aceeași tranzacție cu
rezervarea. Pentru înscrierea gratuită, stocul, biletele, legarea destinatarilor
și notificarea se scriu împreună. Defectele injectate în emiterea plătită au
provocat rollback, iar workerul a putut termina emiterea la reluare. Stripe și
camera au rămas simulate în această rundă. Serverele locale ale rundei au
fost oprite, iar sesiunea Expo de pe 8081 a rămas activă.

## Checkout și livrare pentru promovări

- Aceeași cerere rămâne legată de campanie în tranzacția care rezervă locul.
  La întreruperea conexiunii, rezultatul Stripe este salvat cu un termen separat.
  O sesiune încă deschisă poate fi reluată din lista de campanii.
- Next verifică în API campania din linkul de revenire și arată succesul doar
  după o stare confirmată. Expo Web și Next trimit o cheie de reîncercare.
- Calendarul promovărilor folosește ora Bucureștiului în ambele aplicații.
  Promovarea standard poate intra și în secțiunile Live și În seara asta pe
  Native. Home își actualizează promovările și ține cont de expirarea campaniei.
- În PostgreSQL local au trecut verificările pentru cinci rezervări din șase
  cereri concurente, eliberarea unui loc, reluarea după deconectare,
  activarea după confirmare, expirarea și deduplicarea statisticilor.
  Testele de facturare au verificat o singură intrare în coada de emitere după
  confirmarea simulată în mod live și absența unei facturi fiscale în mod test.
- În Chrome au trecut checkoutul și revenirea din Stripe simulat în Next și
  Expo Web, plus livrarea promovării standard live, excluderea bannerului
  expirat și rotația bannerelor. Verificările TypeScript și de arhitectură
  au trecut.

Validarea pe iPhone fizic și cu serviciile Stripe și de facturare reale rămâne
de făcut. Migrarea cheii de reîncercare a fost aplicată în baza locală de audit.

De făcut la promovări. În statisticile fiecărei campanii, afișează câte bilete
vândute sunt atribuite promovării. Organizatorul poate folosi cifra ca să decidă
dacă merită să cumpere din nou o promovare.

### Corecții din revizia codului

- Sesiunea Stripe are termen de 45 de minute. Rezervările cu sesiune cunoscută
  păstrează regula de expirare după 10 minute.
- Cererea Stripe se salvează în tranzacția rezervării și poate fi reluată cu
  aceiași parametri și aceeași cheie. Workerul coordonează reluările între
  instanțe. O sesiune fără link publicat eliberează locul după termenul Stripe
  și un minut de marjă. Rezervările vechi fără termenul furnizorului rămân la
  verificare manuală.
- Next.js și Native trimit prețul afișat. Dacă prețul diferă, API-ul refuză
  înainte să rezerve locul, iar interfața reîncarcă planurile.
- Home și Discover folosesc aceeași regulă pentru campaniile active și
  retrag promovarea din interfață la expirarea campaniei sau a evenimentului.

## Revizia codului și lista de urmărit

Lista reia [prioritățile din 1 noiembrie](stabilization-plan-2026-11-01.md) și
include funcționalitățile construite între timp. Verificarea de mai jos este
o citire a codului curent. Rezultatele testelor rulate anterior sunt consemnate
în secțiunile precedente. Corecțiile făcute după prima citire sunt consemnate
în secțiunea „A doua trecere prin cod”.

| Flux | Ce am urmărit în cod | Rezultat |
| --- | --- | --- |
| Checkout, tranzacții, bilete, facturi și rambursări | Marcarea unei [plăți trimise](../../api/internal/payments/payment_attempt.go), [vizibilitatea comenzii](../../api/db/queries/tickets.sql#L533), [reluarea Stripe](../../api/internal/payments/checkout_idempotency.go#L84), [emiterea biletelor](../../api/internal/payments/checkout.go#L1194), [facturarea](../../api/db/queries/invoicing.sql#L30) și [stările anulării](../../api/db/queries/refunds.sql#L120). | O rezervare abandonată înainte de plată rămâne în afara listei de tranzacții. Biletele și starea comenzii se scriu în aceeași tranzacție. Factura fiscală se pune în coadă pentru o comandă finalizată, în mod live, când facturarea este activă. Reluarea checkoutului web are problema 3 de mai jos. |
| Dashboard, create/edit, publicare și anulare | [Validarea la creare](../../api/internal/events/events.go#L205), [editarea](../../api/internal/events/events.go#L303), [blocarea și scrierea evenimentului](../../api/db/queries/events.sql#L196) și [cererea de anulare](../../api/db/queries/refunds.sql#L1). | Două probleme de integritate în editare, descrise mai jos. |
| Promovări | [Rezervarea și recuperarea sesiunii](../../api/internal/promotions/checkout_recovery.go), [confirmarea, facturarea și afișarea publică](../../api/db/queries/promotions.sql#L166). | Confirmarea este legată de sesiunea Stripe, iar afișarea verifică starea și perioada evenimentului. Confirmarea campaniei nu reverifică eligibilitatea evenimentului. Comportamentul campaniei plătite când evenimentul se schimbă rămâne de stabilit. |
| Scanner online și offline | [Pachetul și sincronizarea](../../api/internal/tickets/tickets.go#L783), [consumarea biletului](../../api/db/queries/tickets.sql#L420), coada [Native](../../apps/spottr-native/src/scanner/offline.ts) și [Next](../../apps/pulse-app/src/features/tickets/offlineValidationStore.ts). | API-ul leagă pachetul de cont și eveniment, iar scanările reluate au identificator propriu. Două scanere fără conexiune pot accepta local același bilet. Serverul rezolvă conflictul la sincronizare. |
| Garderobă | [Rol, tranzacții și ridicare](../../api/internal/wardrobe/wardrobe.go), [retenție](../../api/internal/wardrobe/retention.go) și folosirea fluxului comun în [Next](../../apps/pulse-app/src/features/wardrobe/useWardrobe.ts) și [Native](../../apps/spottr-native/src/wardrobe/useWardrobe.ts). | Permisiunile și starea ridicării sunt verificate în tranzacție. Retenția după șapte zile păstrează obiectele neridicate. |
| Grupuri, mesaje și bilete pentru prieteni | [Apartenență și reluarea mesajelor](../../api/internal/outings/groups.go), [mesajul de referință](../../api/internal/outings/group_references.go), [store-ul comun](../../packages/app-core/src/social/groups.ts), [transferuri](../../api/internal/outings/transfers.go) și [handlerul chatului vechi](../../api/internal/safetygroups/groups.go). | Referința include grupul, ieșirea și evenimentul. Actualizarea folosește mesajul sursă, cu autorul și ora lui. Schimbarea contului sau pierderea accesului este verificată după cererile în curs. Rutele vechi de chat răspund cu statut de retragere. |
| Conturi, admin și comisioane | [Rol și versiune de sesiune](../../api/internal/auth/sessions.go), logout în [Next](../../apps/pulse-app/src/core/DataProviderContext.tsx) și [Native](../../apps/spottr-native/src/auth/AuthProvider.tsx), [ștergere cont](../../api/internal/users/account_delete.go), [rute admin](../../api/internal/router/router.go#L496) și [revizii de comision](../../api/internal/organizer/commissions.go). | API-ul folosește rolul și starea curentă din bază. Clienții își curăță datele de cont la logout. Actualizarea comisionului verifică revizia, iar comanda salvează valorile calculate la cumpărare. |
| Notificări și erori în admin | [Preluarea notificărilor push](../../api/internal/notifications/push_worker.go#L110), [validarea rapoartelor](../../api/internal/diagnostics/diagnostics.go#L125) și [retenția](../../api/internal/diagnostics/store.go#L52). | Workerul de push are revendicare și reîncercare. Rapoartele au schemă validată și termen de păstrare de 30 de zile. |
| Home, Discover, Feed și navigare Native | [Regula comună de livrare promo](../../packages/app-core/src/events/promotions.ts), [păstrarea listei și hărții](../../apps/spottr-native/src/screens/DiscoveryScenes.tsx), [revenirea la eveniment](../../apps/spottr-native/src/navigation/returnToEvent.ts) și corecția Feed descrisă mai sus. | Lista și harta rămân montate după prima accesare. Revenirea caută instanța evenimentului deja deschis. Revizia codului acoperă aceste căi, iar fluiditatea rămâne o verificare pe dispozitiv. |
| Simulator, limite între aplicații și publicare | [Gardurile bazei simulatorului](../../api/internal/simulator/database.go#L33), [curățarea după ID-ul rulării](../../api/internal/simulator/database.go#L225), [verificarea importurilor](../../tools/check-architecture.cjs) și [workflow-ul din repo](../../.github/workflows/native-ios-ipa.yml). | Simulatorul verifică baza și rolul înainte de migrări. Limita de import dintre aplicații are verificare locală. Fluxul GitHub Actions din repo este pentru împachetarea iOS. Verificările de client, API și migrare pe PR rămân de conectat. |

La resetarea parolei, API-ul verifică din nou tokenul după blocarea contului
și salvează parola împreună cu invalidarea tokenurilor. Actualizarea parolei
incrementează versiunea sesiunii printr-un trigger. Pe Native, rezultatele de
autentificare și refetch sunt legate de sesiunea care le-a inițiat. Verificarea
rolurilor în middleware se execută pentru fiecare cerere nouă. [Resetare](../../api/internal/auth/handler.go#L458) ·
[Versiunea sesiunii](../../api/internal/database/migrations/20261030120000_add_user_session_versions.sql) ·
[Sesiunea Native](../../apps/spottr-native/src/auth/session.ts)

Pentru clienții mai vechi am verificat două contracte. Revenirea din checkout
păstrează rutele existente. Dacă un client vechi încearcă o cumpărare în care
clientul suportă comisionul și omite totalul afișat, API-ul răspunde cu
`CHECKOUT_PRICE_CHANGED` înainte de rezervarea stocului. [Rute](../../api/internal/payments/checkout_return.go#L41) ·
[Protecția prețului](../../api/internal/payments/checkout.go#L868)

### Defecte confirmate prin citirea codului

1. **Editarea poate suprascrie starea de anulare.** Handlerul citește starea
   înainte de tranzacție, blochează ulterior rândul după ID și organizator,
   apoi scrie starea trimisă de formular. Dacă anularea a schimbat starea în
   intervalul dintre citire și blocare, editarea poate scrie peste `cancel_pending`
   sau `refunding`. Situația trebuie respinsă la verificarea stării sub lock.
   [Handler](../../api/internal/events/events.go#L356) · [SQL](../../api/db/queries/events.sql#L196)
2. **Editarea poate salva un interval invalid.** La creare se verifică faptul
   că sfârșitul este după început. La editare, API-ul verifică formatul celor
   două date și le salvează chiar dacă sunt egale sau inversate. Regula trebuie
   aplicată și la editare. [Handler](../../api/internal/events/events.go#L406)
3. **Checkoutul web poate relua un link Stripe deja închis.** În primele
   20 de minute, aceeași cerere de cumpărare poate primi răspunsul `201` păstrat
   în cache înainte ca API-ul să verifice dacă sesiunea s-a terminat sau a expirat.
   Cererea rămâne legată de aceeași comandă. Problema este răspunsul învechit
   primit la reluare. [Handler](../../api/internal/payments/checkout_idempotency.go#L84)

### Alte puncte deschise

- **Promovare după schimbarea evenimentului.** Evenimentul anulat sau încheiat
  dispare din livrarea publică, însă plata poate încă activa campania în baza
  de date. Decizia financiară pentru anulare sau reprogramare trebuie stabilită
  înainte de a automatiza ajustarea campaniei. Statisticile de bilete atribuite
  promovării rămân o propunere de produs. [Confirmare](../../api/db/queries/promotions.sql#L166) · [Livrare](../../api/db/queries/promotions.sql#L559)
- **Organizarea codului.** Păstrează regula de import și mută incremental
  responsabilitățile din controllerele mari de checkout, scanner și dashboard
  când apar modificări în acele zone. Adaugă verificările de arhitectură,
  TypeScript, Go și migrări în fluxul de PR. [Planul de stabilizare](stabilization-plan-2026-11-01.md)
- **Compatibilitate la publicare.** Rămâne de verificat combinația dintre un
  client deja instalat și fiecare schimbare de API sau migrare, inclusiv mesajul
  afișat de clienții vechi când API-ul cere reconfirmarea prețului.

## A doua trecere prin cod

- **Editare și anulare.** Editarea citește din nou evenimentul după ce obține
  blocarea rândului. Verifică starea și termenul curente înainte de orice scriere.
  Folosește aceeași validare de interval la creare și editare. Testul concurent
  a ținut anularea deschisă în PostgreSQL până când editarea a intrat în așteptare,
  apoi a confirmat că editarea răspunde cu `409` și că anularea rămâne în bază.
  [Handler](../../api/internal/events/events.go#L305)
- **Checkout web.** Reluarea deschide Stripe doar pentru sesiunea confirmată ca
  deschisă. Sesiunea finalizată trimite utilizatorul pe pagina de verificare.
  Pentru o sesiune expirată se eliberează stocul înainte de a răspunde cu `409`.
  Rezultatul incert păstrează cheia de reîncercare cu `425`. Reluarea și revenirea
  folosesc contextul Stripe potrivit pentru încasările directe și cele istorice
  făcute prin platformă. [Reluare](../../api/internal/payments/checkout_idempotency.go#L87) ·
  [Revenire](../../api/internal/payments/checkout_reconciliation.go#L21)
- **Ferestre de vânzare.** Crearea și editarea evenimentului, plus endpointul
  dedicat pentru tipuri de bilete, resping intervalele invalide. Testul de editare
  verifică și rollbackul când primul tip de bilet are date valide, iar al doilea
  este invalid. [Regula comună](../../api/internal/common/convert.go#L27) ·
  [Endpointul dedicat](../../api/internal/tickets/tickets.go#L1289)
- **Istoric de promovare.** Ștergerea evenimentului refuză campaniile cu plată
  deschisă, înregistrată sau care necesită verificare. Rezervarea promovării
  blochează evenimentul la verificarea eligibilității, astfel încât ștergerea
  să nu poată trece printre verificare și rezervare. Testul separă o campanie
  anulată și neplătită de una anulată după înregistrarea plății.
  [Ștergere](../../api/internal/events/events.go#L653) ·
  [Rezervare](../../api/internal/promotions/promotions.go#L432)
- **Feed și preîncărcare Home.** Testul de Feed a fost aliniat cu regula deja
  implementată, un singur rând de bilet pentru aceeași persoană și același
  eveniment. Testul de preîncărcare a primit stubul pentru datele promovărilor
  folosite de Home.

### Constatări rămase după corecții

Punctele de mai jos au fost soluționate în runda din 18 noiembrie, descrisă
la finalul auditului.

- **Promovare după anulare sau reprogramare.** Rezervarea și istoricul plății
  sunt protejate acum. Pentru o campanie plătită care nu poate fi livrată,
  rămâne de stabilit ce se întâmplă cu zilele rămase și cum se reflectă asta
  în campanie și facturare. [Confirmare și livrare](../../api/db/queries/promotions.sql#L166)
- **Publicare programată după sfârșitul evenimentului.** API-ul cere ca data
  publicării să fie în viitor, fără să o compare cu sfârșitul evenimentului.
  În worker, publicarea și notificarea preced arhivarea, astfel că o rulare
  întârziată poate anunța un eveniment deja încheiat. [Validare și worker](../../api/internal/events/events.go#L43) ·
  [Actualizarea SQL](../../api/db/queries/events.sql#L225)

### Verificări executate în a doua trecere

- `go test -p 1 -count=1 -json ./...` a trecut cu **718 teste și subteste**
  în 23 de pachete, folosind bazele locale izolate pentru securitate, bilete,
  push și rapoarte. Două teste de concurență au eșuat în rularea completă
  paralelă și au trecut în rularea cu un singur pachet odată.
- Next.js **141**, React Native **862** și `app-core` **234**. A trecut și
  verificarea limitelor de import pe 762 de fișiere sursă.
- Stripe a fost simulat pentru regresiile checkoutului. Testul serverului de
  fixture pentru browser și cinci scenarii ale simulatorului au fost omise de
  suită deoarece necesită propriile configurații. Testele native pe dispozitiv
  și serviciile externe reale rămân verificări separate.
- Jurnale locale în `api/.tmp/critical-flows-20261117/`, cu prefixul `code-review-`.

## Politica de promovare și verificarea notificării — 18 noiembrie 2026

- Reprogramarea folosește datele actualizate ale evenimentului în afișarea
  publică și păstrează începutul și sfârșitul campaniei cumpărate. Când
  anularea este în așteptare, campania dispare din afișare și locul rămâne
  rezervat. După aprobarea anulării, locul din banner se eliberează și
  campania în curs apare anulată în dashboard. Plata confirmată și factura
  sunt păstrate, fără refund automat pentru promovare. Workerul expiră
  sesiunile de promovare încă deschise pentru un eveniment anulat.
  [Livrare și disponibilitate](../../api/db/queries/promotions.sql)
- Publicarea programată trebuie să fie înainte de sfârșitul evenimentului.
  Workerul arhivează evenimentele încheiate înainte de publicare și selectează
  doar evenimente care încă nu s-au încheiat. Inserarea notificării „Eveniment
  nou” verifică din nou starea sub blocarea evenimentului. La preluare, push-ul
  este abandonat dacă evenimentul s-a anulat, este în curs de anulare sau
  s-a încheiat. Durata maximă de livrare a push-ului respectă finalul
  evenimentului. [Publicare](../../api/db/queries/events.sql#L225) ·
  [Crearea notificării](../../api/db/queries/notifications.sql#L5) ·
  [Coada de push](../../api/internal/notifications/push_worker.go#L110)

Pe PostgreSQL izolat au trecut 365 de teste și subteste Go pentru evenimente,
notificări, promovări, facturare și plăți. După adăugarea verificării finale a
linkului de checkout și a regresiei pentru expirarea sesiunii deschise, au trecut
toate cele 32 de teste și subteste de promovare. Stripe și Expo Push au fost
simulate local. Jurnale `promotion-policy-tests.jsonl` și
`promotion-policy-final.jsonl` în directorul auditului.

## Compatibilitate și verificări la pull request

- Testul de upgrade folosește PostgreSQL 18 și Goose 3.20.0. Pornește de la
  schema `20261115200000` din `92811e4`, adaugă o comandă plătită, un bilet,
  facturile și o campanie plătită, apoi aplică migrările și repetă `goose up`.
  Verifică datele anterioare după upgrade prin SQL și prin rutele HTTP reale.
- Cererile de login, profil, bilete, comenzi și sincronizare offline folosesc
  forma JSON din `92811e4`. O sesiune emisă înainte de migrare rămâne validă.
  Retrimiterea unei scanări din pachetul anterior păstrează o singură validare.
- Cererile de checkout găzduit și PaymentSheet din `338c6f1` omit totalul
  confirmat. Când organizatorul suportă taxa, ambele primesc sesiunea așteptată.
  Când taxa revine cumpărătorului, ambele primesc `CHECKOUT_PRICE_CHANGED`,
  fără comandă, rezervare sau cerere Stripe. Pentru acel caz este necesară
  o versiune de client care poate confirma noul total.
- [Workflow-ul Spottr checks](../../.github/workflows/spottr-checks.yml)
  rulează la pull request și poate fi pornit manual. Verifică importurile și
  tipurile celor două aplicații, rulează suitele de regresie și aplică migrările
  de la zero și pe date existente în baze PostgreSQL dedicate fiecărei rulări.

Local au trecut verificarea de arhitectură, tipurile, 141 teste Next.js, 862
React Native și 234 din codul comun. Au trecut suita Go cu PostgreSQL și
verificările dedicate de upgrade și checkout. Workflow-ul a trecut `actionlint`.
Stripe a fost simulat, iar compatibilitatea s-a verificat prin contractele HTTP
istorice. Prima execuție pe runnerul GitHub și proba unui build vechi pe iPhone
rămân de validat.

### Checkout de promovare în React Native Web

Decodorul strict din `92811e4` respinge câmpul `expectedTotalBani` cu `400`.
React Native și Next trimit câmpul când planul anunță suport pentru el.
Cu vechiul catalog, ambele verifică suma și detaliile campaniei rezervate înainte
de a deschide Stripe. În testul React Native Web din Chrome, o eroare de citire
și apoi o schimbare de preț au ținut plata închisă. După confirmarea noului
preț, plata s-a deschis din aceeași rezervare, cu o singură cerere de checkout.
Testele folosesc PostgreSQL local și Stripe simulat. Sesiunea live din staging
nu a fost verificată.

## Continuarea auditului — 18 noiembrie 2026

### Anulare în timp ce se reia plata unei promovări

Am ținut răspunsul Stripe deschis în test, apoi am schimbat starea în
PostgreSQL. Atât după trecerea evenimentului în `cancel_pending`, cât și după
anularea campaniei, reluarea întorcea `201` cu linkul de plată. Corecția
verifică starea curentă a campaniei, sesiunea asociată și publicarea
evenimentului imediat înainte de a răspunde. Prima deschidere și reluarea
folosesc aceeași verificare. Ambele cazuri returnează acum `409` fără link.
[Verificarea](../../api/internal/promotions/checkout_retry.go#L75) ·
[Testul de regresie](../../api/internal/promotions/checkout_integration_test.go#L220)

### Scenariile simulatorului

Am rulat pe o bază locală dedicată cele cinci teste de integrare ale
simulatorului, cu 19 teste și subteste trecute. Scenariile au folosit rutele
HTTP ale aplicației și PostgreSQL. Au acoperit confirmări întârziate și
duplicate, răspuns pierdut, refuzul accesului, ultima rezervare la flash sale,
reconectarea, raportarea în admin, referințele din chat și oprirea/reluarea
scenariului Total. Total a rulat cu 8 participanți și 2 organizatori.

Suita Go cu PostgreSQL a trecut cu 731 de teste și subteste, inclusiv cele
36 din promovări. Suita generală a omis cele șapte teste cu configurare
explicită, dintre care cele cinci de simulator au fost rulate separat mai
sus. Au trecut și verificarea de arhitectură și `actionlint`. Stripe a fost
simulat. Jurnalele sunt în `api/.tmp/critical-flows-20261117/`, cu prefixul
`continued-`.

## Verificarea checkoutului — 18 noiembrie 2026

| Scenariu | Rezultat local |
| --- | --- |
| Stripe deschis, aplicația închisă înainte de Pay | Comanda rămâne o rezervare internă. Lipsește din tranzacții, iar expirarea confirmată eliberează stocul o singură dată. Nu se emit bilete, factură sau notificare de cumpărare. Pornirea aplicației rămâne liniștită în testul de recuperare React Native. |
| Plata trimisă și confirmată | Tranzacția devine vizibilă la prima dovadă de trimitere. Biletele apar după confirmare. Pentru o comandă eligibilă, factura poate fi pusă în coadă după confirmare și se atașează aceleiași tranzacții. |
| Aplicația închisă după plată, confirmare întreruptă | Procesul de reconciliere al serverului recuperează comanda fără cerere de la client și fără un webhook nou. Testul injectează și erori PostgreSQL în timpul emiterii. La reluare, biletele apar o singură dată și își păstrează identificatorii și codurile QR la confirmări repetate. |

- PostgreSQL izolat și procesator simulat. Au trecut 312 teste și subteste în
  `payments`, `tickets` și `invoicing`, cu zero omise în aceste pachete.
- Au trecut 95 de teste selectate React Native și 22 Next.js. Cinci scripturi
  Chrome au trecut cu API simulat, trei pe un export React Native Web proaspăt
  și două pe Next.js local. Au verificat checkoutul, returul, confirmarea și
  vizibilitatea tranzacțiilor pentru plată abandonată, eșec și rambursare.
- Verificarea fizică rămâne deschisă. Se repetă cele trei scenarii cu Stripe în
  mod test pe builduri instalate iOS și Android, inclusiv întreruperea la 3DS.
  Rămân de verificat livrarea prin webhookurile Stripe și portofelele native.
  Emiterea reală Oblio/SmartBill este acoperită la punctul de facturare.
- Jurnale locale în `api/.tmp/critical-flows-20261117/`, cu prefixul
  `checkout-acceptance-`. Următorul punct din listă este My Tickets, comenzi și
  transferuri.

## My Tickets, comenzi și transferuri — 18 noiembrie 2026

- **Export după expirarea sesiunii în Next.js.** Am oprit generarea înainte de
  rasterizarea QR-ului, am declanșat fluxul real de expirare și am reluat
  generarea după dispariția portofelului. Înainte de corecție, browserul
  primea PDF-ul contului delogat. Butonul verifică acum sesiunea de la pornirea
  exportului chiar înainte de descărcare. Proba de regresie a trecut.
  [Butonul PDF](../../apps/pulse-app/src/components/tickets/TicketPdfButton.tsx)
- **Portofelul Next.js în ferestre scunde.** La 320 × 568, conținutul avea
  `scrollWidth=351` într-un viewport de 320 px. Acțiunile din ticket preview
  ocupă acum un rând pentru linkuri și un rând pentru navigare și PDF în
  ferestrele scunde. QR-ul a fost decodat în Chrome la 320 × 568, 390 × 667,
  390 × 844, 844 × 390 și 1280 × 800.
  [CSS-ul biletului](../../apps/pulse-app/src/components/tickets/ticketPass.module.css)
- **Portofel și export web.** În React Native Web au trecut ordonarea,
  gruparea, History, stările Active/Used/Expired, alegerea QR-ului, erorile și
  listele mari. Am verificat fișierul PDF generat și am decodat imaginea QR
  trimisă generatorului pentru biletul VIP selectat. În Next.js am verificat
  PDF-ul individual, sumele păstrate și PDF-ul de invitații în lot.
  Suitele de comenzi confirmă și vizibilitatea tentativelor trimise, a
  comenzilor rambursate și a celor gratuite în ambele aplicații web.
- **Transfer între două conturi.** Pe Go și PostgreSQL izolat, cu ambele
  interfețe web, cumpărătorul a obținut un bilet propriu și o ofertă pentru
  prieten. Destinatarul a primit biletul după acceptare. Testele API confirmă
  că vechiul QR este invalidat o singură dată, că cel nou funcționează și că
  tranzacția financiară rămâne la cumpărător. Browserul a folosit emiterea
  gratuită, iar emiterea cu plată a fost verificată cu Stripe simulat în Go.
- **Teste executate.** 361 de teste și subteste Go în `tickets`, `outings` și
  `payments`. Fixture-ul opt-in a fost rulat separat pentru cele două browser
  flows cu API real. Au mai trecut 72 de teste React Native, 8 Next.js, 17
  `app-core` și verificarea TypeScript Next.js. Jurnale locale cu prefixul
  `wallet-` în `api/.tmp/critical-flows-20261117/`.
- **Rămâne pe dispozitiv.** Deschiderea unui bilet salvat după repornire fără
  rețea, comportamentul luminozității, exportul PDF prin meniul nativ și
  citirea fizică a QR-ului. Următorul punct este Scanner și intrare.

## Verificările locale pentru punctele 3–17 — 18 noiembrie 2026

| Punct | Probă executată și rezultat |
| --- | --- |
| 3. Scanner și intrare | Două conturi de poartă au primit pachete offline reale cu același bilet și au sincronizat în paralel. Un rezultat `accepted`, unul `already_validated`, aceleași răspunsuri la retry. A trecut de cinci ori, alături de proba cu 100 de scanări online concurente. Ambele aplicații web au trecut probele de scanner cu cameră simulată. În Native Web au mai trecut istoricul propriu/al echipei, revocarea accesului, schimbarea linkului temporar în timpul unei validări și sincronizarea după încheierea evenimentului. |
| 4. Anulări și rambursări | Suita Go cu PostgreSQL a reverificat anularea concurentă cu editarea, cursa dintre rambursare și confirmare, protecția stocului și verificarea contului/sumei. Stripe simulat. |
| 5. Comisioane, finanțe și facturare | API-ul și Admin din Native Web au trecut moștenirea standardului, comisionul negociat, resetarea, datele invalide și conflictul de revizie. Checkout-ul Next a verificat 5% + 1,50 lei. Testele de facturare au trecut emiterea după confirmare, gratuitatea facturării automate și protecția împotriva duplicării. Simulările au citit situațiile financiare ale organizatorilor. |
| 6. Promovări | Au trecut suita Go, reluarea și revenirea din checkout în browser pe Next.js și afișarea din Home în Native Web. Probe locale pentru oprire la anulare, păstrarea perioadei cumpărate și stările Stripe simulate. Situația vechiului API este documentată în secțiunea despre `expectedTotalBani`. |
| 7. Garderobă | Au trecut alocarea, rolurile, predarea, ridicarea parțială, confirmarea clientului, „Neridicate” și retenția concurentă. Native Web a folosit QR sintetic, iar simulatorul a rulat comenzile reale pe PostgreSQL. |
| 8–10. Conturi, Dashboard, Admin | Au trecut separarea conturilor și a rolurilor, ștergerea contului, validarea etapelor de creare/editare și protecția Admin la dublă trimitere. Rulate în Go și Chrome cu conturi sintetice. Admin a primit rapoarte de diagnostic în scenariul local, cu rol verificat. |
| 11–12. Grupuri, chat, Feed și notificări | Probele anterioare cu două conturi și API real au fost completate cu 17 măsurători de sheet-uri Native Web și testul Next al scrollului chatului inclusiv cu viewport de tastatură simulat. Feed a verificat apăsări, retry și paginare. Inboxul a verificat gruparea, citirea și notificări sosite în timpul unui refresh. Rutele legacy rămân retrase, iar pagina de intrare veche direcționează spre grupuri permanente. |
| 13–14. Descoperire și navigare | Lista și harta păstrează scenele, geometriile și scrollul în proba de reconciliere React, inclusiv după peste 25 de schimbări. Native Web a trecut sincronizarea pinurilor, Search, story și navbar sub sheet-uri. Next.js a trecut Map → Home, Back și scrollul restabilit, filtrele și traseul Home → Search → eveniment → Back. Aceste probe măsoară Chrome și logica scenei. |
| 15. Cod, API și date | `go build ./...` și 731 de teste și subteste Go în suita generală. Au urmat proba dedicată celor două porți și rulările opt-in ale simulatorului. Au trecut 862 React Native, 141 Next.js și 234 `app-core`, verificările TypeScript, regulile de arhitectură pentru 762 de fișiere și `actionlint`. Compatibilitatea cu un client vechi și migrarea cu date existente au dovezi în secțiunea anterioară. |
| 16. Trafic și recuperare | Rulare Total la 100, apoi la 1.000 de participanți cu 4 organizatori pe API și PostgreSQL local. Am restaurat backupul sintetic într-o bază nouă și am comparat conținutul evenimentului, comenzii, biletului, facturii, campaniei și versiunea migrărilor. Toate au coincis. |
| 17. Parcurs complet | Simulatorul a combinat evenimente, invitații, mesaje, plăți simulate, transferuri, scanare și garderobă prin API. Probele de browser și anulările au rezultate locale separate. Parcursul de acceptanță integral, cu telefon, procesatori și staging, rămâne deschis. |

### Rezultatul Total și corecțiile testelor

- La **100 de participanți** au trecut 3.714 cereri HTTP, cu 78 de bilete
  emise, 43 scanate și zero erori neașteptate. La **1.000** au trecut
  **38.598 cereri**, cu **842 bilete emise**, **189 scanate**, **126 grupuri**,
  **39 evenimente** și zero erori neașteptate conform raportului. Vârful a fost
  de **8 actori activi simultan**. În runda de 1.000, loginul a avut p95 de
  ~143 ms și p99 de ~408 ms, măsurate local.
- Prima rundă de 1.000 a ieșit cu `429` la `GET /outings/groups`. Contul
  operatorului din test trimitea cereri la 100 ms, peste limita reală de 180
  cereri pe minut. După schimbarea intervalului la 500 ms, proba a trecut
  fără `429` în jurnal. Rapoartele de trafic sunt dovezi pentru acest PC,
  cu furnizori simulați și concurența configurată.
- Am actualizat probele Chrome care foloseau vechiul chat per eveniment,
  selectorul vechi de bilete, Leaflet sau adrese fixe de preview. Testele
  verifică acum interfețele și rutele curente. Testul navbarului a confirmat
  zero cadre cu componenta demontată în cele trei treceri pe Web.
- Alte 18 teste și subteste opt-in ale simulatorului au trecut după proba
  de 1.000. Au inclus flash sale, plată refuzată, confirmare întârziată sau
  duplicată, răspuns pierdut, reconectare și raportarea în Admin. Proba Feed
  cu acțiuni, confidențialitate și autentificare a trecut în ambele aplicații web.

### Validări de acceptanță rămase

- Builduri iOS și Android. Cameră și QR fizic, două porți în condiții de
  rețea reale, offline după repornire, export PDF și luminozitate, swipe-back,
  tastatură, performanța navbarului, Discover și sheet-urile.
- Stripe de test, Stripe Connect, 3DS și portofele de plată, APNs/FCM,
  email și emitere/retur Oblio/SmartBill cu conturi de test.
- Staging. Verificarea campaniei plătite pe API-ul publicat, alertele, o
  restaurare din backup AWS, capacitatea cu trafic simultan și proba finală
  de la publicare și cumpărare până la intrare și reconciliere. Prima rulare
  a workflow-ului pe GitHub și un client vechi instalat rămân de confirmat.

Probe locale în `api/.tmp/critical-flows-20261117/`, cu prefixul `remaining-`.
