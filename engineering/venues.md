# Cluburi și ediții în SPOTTR

## Amenajări cu încăperi (schema 3)

O zonă ocupă un nivel fizic. Încăperile din `zone.spaces` sunt partiții în acea zonă.
Suprafața nepartiționată rămâne utilizabilă. Podeaua unui acoperiș se află la cota
clădirii plus 0,35 m. O sală pe acoperiș păstrează `kind: roof` și nivelul zonei,
independent de pereți și de înălțimea liberă. `entrance` este accesul la locație.
Ușa unei încăperi indică segmentul local și fracția pe muchia ordonată canonic.

Prima editare de mobilier sau creare de încăpere materializează amenajarea într-o
listă explicită în `appearance.objects`. Pozițiile se măsoară în metri ENU relativ
la ancoră. Rotația v3 se măsoară în grade de la est, în sens trigonometric.
Lista goală înseamnă amenajare goală. Catalogul de dimensiuni este în
`packages/app-core/src/maps/venueCatalog.json`. Copia inclusă în Go se verifică prin
`TestRoomAndFurniture`. Proiectul comun `api/internal/venues/testdata/venue_room_v3.json`
este fictiv. Conturul de referință și atribuirea OpenStreetMap sunt în `roof_fragment.json`.

Ordinea de lansare este migrarea Goose `20261231030000_venue_spaces.sql`, API, apoi
clienții. O comandă de editare indică `designSchemaVersion: 3`. După salvarea unei
versiuni v3 la acea revizie a locației, un editor anterior primește 409
`DESIGN_UPGRADE_REQUIRED` la încercarea de suprascriere. Proiectele vechi rămân
în istoric. Migrarea inversă retrage constrângerea și păstrează datele v3. La
revenirea la o versiune anterioară a aplicației păstrați un API compatibil cu v3.
Validarea pe telefon fizic rămâne necesară pentru stratul nativ și WebView.

În Studio → Cont → Editor 3D selectați terasa. În Spațiu → Împarte spațiul,
atingeți două puncte pe margine și apoi partea de închis. Alegeți peretele,
ușa, înălțimea și acoperișul. Bar central propune mutările necesare înainte de
confirmare. Folosiți Verificare pentru confirmarea geometriei și publicare.

## Probă cu două sesiuni

1. Ana folosește un cont de organizator. Din Studio → Cont (Setări pe desktop) → Organizație → Înregistrează un club caută numele, orașul și adresa și revendică locația găsită sau înregistrează un club. Pentru un pin manual apropie harta, mută punctul în centru și confirmă coordonatele. Folosește date de test.
2. Pentru prima verificare este necesar un administrator Owner independent. Acesta intră în Admin → Parteneri → Verificări cluburi → În așteptare (pe telefon, prin Mai mult), deschide solicitarea, verifică datele și alege Aprobă → Confirmă. Dacă au trecut 10 minute de la autentificare, se conectează din nou înainte să confirme. Pentru o demonstrație cu doar Ana și Dan pornește cu un club deja verificat.
3. În Studio → Cont, Ana găsește secțiunea cu numele clubului și deschide Editor 3D → Clădire. Corectează conturul și etajul, confirmă amprenta, alege latura și poziția intrării, apoi publică. O schiță privată poate fi salvată înainte de confirmare.
4. Dan folosește un alt browser sau un telefon cu un cont de organizator eligibil. În Studio → Evenimente creează o ediție de test. La locație alege Spottr, caută clubul Anei și confirmă. Verifică mai întâi schița și apoi publică. Nu folosi încasări reale.
5. Ana deschide Ediții și cereri. Confirmă doar ediția. Alternativa de parteneriat se aplică și edițiilor viitoare până la revocare. Verifică profilul public, apoi harta de descoperire la zoom de cel puțin 17,8. Lumina este activă numai în timpul unei sesiuni eligibile.
6. Ana mută ușa din Intrare și publică o versiune nouă. Reîncarcă harta și verifică poziția. Dan păstrează inventarul și proprietatea asupra ediției. Pentru a testa o adresă greșită folosește o ediție fără vânzări. După contestare, Dan poate solicita reverificarea în Cluburile mele.

## Componente și revenire

- Migrația aditivă `api/internal/database/migrations/20261230190000_venues.sql` separă clubul, membrii, invitațiile, partenerii, modelele și verificările de organizatorul comercial. Triggerele amânate verifică starea finală a ediției la commit. Nu există backfill automat al edițiilor istorice.
- `api/internal/venues`, `api/internal/events/venue.go`, routerul, Admin, notificările și ștergerea contului acoperă autorizarea, proiecțiile, versiunile și auditul. Schimbarea proprietarului închide invitațiile, accesul echipei anterioare și parteneriatele viitoare. Noul proprietar trebuie să reinvite echipa.
- Sursele contractelor sunt în `packages/api-schema` și `api/db/queries/events.sql`. Clienții sunt generați în `packages/api-client` și `api/db/generated`. Locația se transmite prin `locationSelection`. O editare care omite selecția păstrează locația existentă, cu verificare pentru mutări implicite ale edițiilor noi.
- `packages/app-core/src/venues` și `maps/venues.ts` oferă logica comună, geometria și proiecția editorului. `packages/browser-core/src/maps` și adaptoarele native folosesc volume MapLibre. În editor se folosește proiecție SVG, cu rotire în pași și mod plan. Nu există o replică fotorealistă a prototipului. Firma de pe hartă este un panou geometric simplificat. Textul este previzualizat în editor. Coperta se alege din ediții confirmate. Nu există încă upload separat de siglă.
- Înregistrarea contului folosește fluxul obișnuit de organizator. Cererile noi se trimit din Studio. Profilul personal afișează accesul contextual doar pentru invitații, cereri în lucru sau o apartenență existentă. `GET /users/me/venues?summary=true` oferă rolurile, cluburile și disponibilitatea funcțiilor. Istoricul și detaliile cererilor se încarcă la deschiderea secțiunii. Notificările și linkurile publice rămân valabile.
- Migrația `20261231010000_venue_studio.sql` acordă rolul de organizator proprietarilor activi ai cluburilor aprobate, inclusiv după aprobarea cererilor vechi, reactivarea clubului și transfer. Nu modifică verificarea firmei, acordul, Stripe sau drepturile echipei. Pentru un cont vechi poate fi necesară reautentificarea, apoi completarea datelor firmei în Studio. La revenirea migrației, rolurile acordate se păstrează pentru a proteja evenimentele și comenzile existente.
- Când selecția de cluburi e activă, la o ediție nouă cu un singur club propriu, locația se completează automat. Dacă sunt mai multe, organizatorul alege clubul. Verifică și un eveniment existent, o schiță locală salvată și un organizator fără club propriu. Acestea își păstrează locația și selecția obișnuită. Interfețele de administrare sunt în `apps/pulse-app/src/app/clubs` și `apps/spottr-native/src/venues`.
- La pornirea API-ului, `SPOTTR_VENUE_MANAGEMENT`, `SPOTTR_VENUE_SELECTION` și `SPOTTR_VENUE_RENDER` acceptă `1` sau `0`. În absența lor activarea implicită necesită simultan baza și URL-ul de staging. Pentru revenire setează mai întâi randarea la 0, apoi selecția și scrierile la 0 dacă este necesar, în configurația serviciului și repornește serviciul. Citirile și operațiile de remediere rămân disponibile. Păstrează schema și datele. Un backend anterior nu cunoaște regulile de protecție pentru locațiile noi, deci după primele scrieri nu reveni la acel binar fără o versiune compatibilă. Nu executa down pe date active.

## Verificări locale pe Windows

Am comparat cu `44b2f4d`. Datele de test au fost sintetice. Baza PostgreSQL 18 temporară a fost separată de staging.

| Scenarii | Probe efectuate și limite |
| --- | --- |
| A01–A02 | Verificare TypeScript și navigare cu sesiune simulată. Activarea prin e-mail, Google și reluarea pe un alt dispozitiv rămân de probat cu furnizorii reali. |
| A03–A05 | Test Go cu creare, aprobări concurente, cerere concurentă duplicată, retry și revizie veche. Matricea completă de MFA, roluri și sedii similare nu a fost parcursă în browser. |
| A06–A09 | PostgreSQL cu invitații, destinatar greșit, consum repetat, manager, designer, publicare refuzată, revocare urmată de retry, transfer și refuzul autoaprobării. Eligibilitatea comercială și circuitul complet de aprobare Stripe pentru Ana nu au fost validate pe staging. |
| E01–E03 | Editare, club, respingerea unei selecții nule, coordonate incomplete și revizie veche. Zero cereri în schiță și o singură cerere la publicare repetată. Interfața de pin a fost deschisă cu dale reale. Programarea cu worker întârziat nu a fost simulată integral. |
| E04–E07 | Confirmare și parteneriat, reprogramare, răspuns învechit, contestare, eliminarea coordonatelor din răspunsul public, solicitare de reverificare. Schiță privată, publicare și restaurare 3D. Nu au fost auditate toate proiecțiile de adrese din bilete, grupuri și e-mailuri. |
| E08–E11 | Suitele Go pe PostgreSQL și upgrade cu contracte vechi, comenzi, bilete și sincronizare offline. Nu sunt acoperite toate combinațiile de anulări, plăți concurente, revocări și livrări push pe telefon. |
| M01–M02 | Teste App Core pentru limite, pauze, sesiuni anulate, schimbare de oră, grupare, volume invalide și plafonare. Paritatea tuturor exemplelor JSON pe dispozitive nu este certificată. |
| M03–M06 | Testele native de lifecycle, test de inversare a laturii, mutare a ușii și capturi pentru parter, terasă, spate, schimbarea laturii și pin. Rămân gesturile pe dispozitive fizice și verificarea cu dale lipsă în release. |
| M07 | Măsurători în Chrome mai jos. Câte 20 de cicluri de deschidere și închidere a editorului în Next și Expo Web. |
| U01–U02 | Capturi Chrome de la 320, 375, 390, 430, 768 și 1440 px, fără depășirea lățimii documentului. Nu s-au rulat swipe nativ, tastatura fizică, sesiuni în background sau toate fluxurile operaționale cu camere reale. |

`task db:generate`, `pnpm run codegen`, `pnpm run check:architecture`, verificările TypeScript și buildul Next.js au trecut. CLI-ul Next.js a afișat un avertisment de securitate la build. Nu am schimbat versiunea. Exporturi Expo web, iOS și Android reușite. Un export Hermes nu constituie o instalare pe telefon.

`go test -p 1 -count=1 ./...` a trecut, la fel testul de upgrade separat și `go test -count=3 -run TestVenueLifecycle ./internal/events`. În frontend au trecut 603 teste App Core, 163 Next și 1010 native. Cele 3, 3 și respectiv 28 de teste eșuate au eșuat și pe fișierele inițiale, cu aceleași dependențe locale. Sunt în principal în Grupuri, teste de aspect, pregătirea autentificării și recuperarea checkoutului. Scriptul de browser Studio a trecut pașii de inițiere, încărcare și anulare, apoi a expirat așteptând `flow-edition-template` inclusiv pe exportul precedent.

## Măsurarea hărții

Chrome headless, MapLibre cu fundal simplu local, 30 s de pan, zoom și rotație pentru fiecare combinație. P50 aproximativ 6,1 ms și P95 aproximativ 6,2 ms între apelurile requestAnimationFrame în toate probele. Coloana cu intervale lente numără întârzierile peste 25 ms. Nu măsoară direct cadrele pierdute pe GPU. Memoria reprezintă heap-ul JS raportat de browser în MB zecimali, afectat de colectarea automată. Dimensiunea este a datelor sintetice serializate. Nu au fost apeluri la API. S-au încărcat două resurse la inițializare și zero în probele ulterioare.

| Cluburi | 3D | Octeți | Volume generate | Cadre | Peste 25 ms | Heap înainte → după |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 1 | oprit | 131 | 0 | 4947 | 1 | 5,3 → 19,3 |
| 1 | pornit | 554 | 28 | 4938 | 2 | 19,3 → 26,1 |
| 10 | oprit | 1354 | 0 | 4951 | 0 | 26,1 → 18,8 |
| 10 | pornit | 5584 | 238 | 4952 | 0 | 18,8 → 20,3 |
| 30 | oprit | 4240 | 0 | 4951 | 0 | 20,3 → 31,8 |
| 30 | pornit | 16930 | 336 | 4947 | 1 | 33,3 → 15,3 |
| 100 | oprit | 14341 | 0 | 4940 | 1 | 15,3 → 32,5 |
| 100 | pornit | 56641 | 336 | 4879 | 5 | 32,5 → 12,9 |

Limita este 24 de cluburi per lot și detalii pentru primele 8. Numărul de volume generate este anterior decupării la viewport. Verificarea fizică pe iPhone, Android și fallback WebView rămâne necesară.
