# Organizer Studio · actualizări periodice și costuri

Evaluare locală din 12 decembrie 2026. Reperul anterior este commitul `2badb3a`. Frecvențele sunt nominale. Testele din browser au folosit răspunsuri HTTP de test. Măsurătorile de execuție SQL folosesc PostgreSQL local cu date sintetice.

## Trafic estimat în timpul unui eveniment

Am presupus trei sesiuni React Native în prim-plan pentru fiecare eveniment. Un organizator urmărește Dashboard, un operator are scannerul deschis pe un eveniment și altul lucrează la garderobă cu un cont de organizator. Prima estimare presupune că nu e deschisă fișa unui obiect. Un eveniment fără dispozitive active în Studio nu generează acest trafic.

| Ecran | Cereri pe minut înainte | După | Ce se citește |
|---|---:|---:|---|
| Dashboard activ | 4 | 4 | Evenimente și statistici la 15 s |
| Scanner | 6 | 6 | Lista autorizată la 15 s, totaluri la 30 s |
| Garderobă activă | 24 | 12 | Situația la 5 s, fără recitirea catalogului la fiecare pas |
| Total | 34 | 22 | Reducere de 35,3% |

| Evenimente | Cereri/min înainte → după | Cereri/s înainte → după | Cereri evitate/oră | JSON evitat/oră în exemplul cu istoric plin |
|---:|---:|---:|---:|---:|
| 10 | 340 → 220 | 5,67 → 3,67 | 7.200 | 45,3 MB |
| 100 | 3.400 → 2.200 | 56,67 → 36,67 | 72.000 | 452,7 MB |
| 500 | 17.000 → 11.000 | 283,33 → 183,33 | 360.000 | 2,26 GB |

Pentru alte configurații, cu D dashboarduri active, S scannere și G puncte de garderobă, formula RN pe minut este `4D + 6S + 24G` înainte și `4D + 6S + 12G` după. În Next.js scannerul citește lista la intrare sau reîncărcare, fără intervalul de 15 s al aplicației native. Se înlocuiește `6S` cu `2S`, deci 30 → 18 cereri/min pentru cele trei ecrane. Temporizatorul web pentru Dashboard adaugă 0–20% la interval după terminarea cererii.

- Cu un obiect selectat pe toată durata se adaugă anterior 12 citiri/min per punct. Acum se adaugă doar când obiectul lipsește din pagina proaspăt primită. Cu obiectul în pagină, totalul RN devine 46 → 22 cereri/min. În afara paginii este 46 → 34.
- Alte ecrane deschise și rolurile multiple trebuie numărate separat. Conturile cu dublu rol puteau reciti și lista personală la fiecare pas. Modelul nu include această economie.
- La ore fără evenimente apropiate, patru sesiuni RN deschise pe Dashboard, campanii fără plată în curs, facturi finalizate și selectorul garderobei generează împreună 32 → 7 cereri/min.
- Sunt excluse pornirea, revenirea în aplicație, schimbările de ecran, comenzile operatorilor, actualizările după scriere, recuperarea offline, solicitările manuale, notificările și restul aplicației. Pentru dimensionare trebuie adăugate explicit scanările și operațiunile de garderobă din ora de vârf. Un rezultat de validare online poate declanșa și o citire imediată a totalurilor.

### Volumul datelor

Exemplul folosește un catalog cu un eveniment (265 B), o listă de 50 de înregistrări de audit (6.001 B în loc de 2 B pentru lista goală) și un răspuns de totaluri cu 200 de bilete, zero scanări, un bilet și cursor înainte, fără bilet și cursor după (195 → 50 B). Am măsurat dimensiunea JSON compact pentru catalogul și istoricul sintetice din PostgreSQL și am modelat răspunsurile scannerului după schema API.

Economia este `12 × (265 + 6001 − 2) + 2 × (195 − 50) = 75.458 B/min/eveniment`. Cu istoricul gol, același model economisește 3.470 B/min/eveniment. Dimensiunile sunt înainte de compresie, fără antete și TLS, în unități zecimale. Numărul de evenimente vizibile pentru fiecare operator, lungimea câmpurilor, selecția și istoricul schimbă rezultatul. Costul în bani depinde de tarifele furnizorului, de traficul comprimat și de resursele bazei de date.

## Ce se actualizează

| Modul | Politică și limite |
|---|---|
| Dashboard | 15 s de la o oră înainte de începerea unui eveniment publicat până la final, 60 s altfel. Ceasul local permite schimbarea ritmului chiar dacă datele sunt identice. O singură agregare SQL pentru bilete emise, scanate și deținători distincți. Rezervările neplătite rămân separate. |
| Evenimente, editor, administrare, companie, documente și finanțe | Încărcare la cerere și actualizare după acțiuni. Ceasurile de afișare și verificarea locală a ferestrei de plată nu fac polling HTTP. Confirmarea furnizorului rămâne separată. |
| Promovări | 15 s cât există plăți în așteptare și 60 s în rest. Revenirea din plată declanșează reconcilierea. RN evită a doua citire după invalidarea reușită. |
| Facturare | RN citește facturile la 10 s în procesare și la 60 s în rest. Configurația se citește la intrare și la acțiunile relevante. Next.js păstrează intervalul de 10 s doar cât există operațiuni în așteptare. Sunt incluse rambursările. |
| Achiziții personale | Numai fila activă. Next.js menține 10 s pentru lista vizibilă. RN menține 10 s pentru comenzi și 5 s la afișarea biletului, cu recuperarea existentă pentru date offline. |
| Validare bilete | POST-ul de validare rămâne imediat. Citirea cu `totalsOnly=true` verifică accesul, numără biletele eligibile și invitațiile active fără numele deținătorului, paginare ori sortare. În Next.js, dacă se încheie o scanare în timpul unei citiri, se cere o nouă stare imediat după aceasta. Accesul, sincronizarea offline și decizia de admitere rămân separate de contoare. |
| Garderobă | 15 s la alegerea evenimentului, 5 s la punctul de lucru inclusiv pentru obiectele neridicate. Catalogul este refolosit la selectare. La revenire se verifică din nou. `includeAudit=false` omite citirea jurnalului în afara Istoricului. Nu afectează scrierea lui. Rândul selectat și lista folosesc aceeași proiecție SQL și același control de acces. |
| Protecții | Citirile garderobei pot lua simultan blocarea partajată a evenimentului. Comenzile folosesc în continuare blocarea exclusivă, verificarea permisiunii după obținerea blocării și reviziile obiectelor. Actualizările periodice se opresc pentru ecranele ascunse sau în fundal. Încetinirea după erori pentru Dashboard, promovări și facturi nu se aplică validărilor și comenzilor. |

Cele două opțiuni API sunt facultative. Un client mai vechi primește răspunsul complet. Un server vechi ignoră opțiunile și face interogările anterioare. Cererea de totaluri păstrează `limit: 1` pentru acest caz. Nu este necesară migrarea schemei bazei de date.

## Măsurători SQL

PostgreSQL 18.4 local, un organizator distinct per eveniment, câte 200 de comenzi finalizate cu un bilet, un singur deținător per eveniment, 50 de intrări de audit per eveniment și fără obiecte depozitate. Pentru fiecare volum am executat `ANALYZE`, apoi `EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)` cu JIT dezactivat, o încălzire și 24 de execuții secvențiale pentru fiecare interogare. Timpul este cel al execuției SQL, fără autentificare, rețea și serializare HTTP.

| Evenimente în bază | Dashboard mediană, ms | Dashboard p95, ms | Totaluri mediană, ms | Totaluri p95, ms |
|---:|---:|---:|---:|---:|
| 10 | 2,233 → 1,039 | 3,566 → 1,756 | 0,788 → 0,636 | 1,877 → 1,066 |
| 100 | 3,380 → 1,647 | 7,379 → 3,264 | 1,419 → 1,067 | 3,144 → 1,723 |
| 500 | 2,642 → 1,205 | 6,406 → 1,673 | 1,314 → 0,774 | 2,431 → 1,411 |

La 500 de evenimente, numărul mediu de accesări din memoria tampon a PostgreSQL a trecut de la 2.665 la 887 pentru Dashboard și de la 1.460 la 860 pentru totaluri. Interogările eliminate de la fiecare actualizare a garderobei costau separat 0,190 ms pentru catalog și 0,349 ms pentru jurnal, la mediană. Nu am măsurat costul complet al garderobei cu depozite reale.

Am rulat și `pgbench` pe setul de 500 de evenimente și 100.000 de bilete, în mod prepared, cu 8 conexiuni, 4 fire și 100 de tranzacții de citire per conexiune, seed 4761. Fiecare tranzacție alege un eveniment, citește Dashboard și totalurile scannerului. Ordinea rundelor a fost vechi, nou, nou, vechi. Mediile au fost 8,636 și 8,144 ms înainte, respectiv 4,682 și 4,664 ms după. Toate cele 3.200 de tranzacții s-au încheiat fără eroare. Testul folosește 8 clienți SQL. Capacitatea API-ului cu 500 de evenimente și operațiuni simultane rămâne de măsurat într-un mediu reprezentativ.

## Verificări ale clienților

Am rulat ecranele reale în Chrome headless la dimensiuni mobile, pe Expo Web și Next.js, cu date sintetice și interceptarea cererilor în browser.

- După intrarea în garderobă, succesiunea a fost catalog → situația evenimentului, apoi două citiri ale situației în 10,6 s. Am simulat ascunderea documentului timp de 5,6 s, fără cereri. Revenirea a reîncărcat catalogul și situația.
- În scanner, timp de 33 s după stabilizarea ecranului, am observat câte o actualizare a totalurilor în ambele aplicații și două actualizări ale listei în Expo Web. Derularea și reperul urmărit pe ecran s-au deplasat cu 0 px. La intrarea în selector și deschiderea scannerului, Next.js în dezvoltare a trecut de la 4 la 2 cereri pentru lista de evenimente și de la 4 la 2 pentru contoare, inclusiv citirea din selector. Această diferență la montare nu intră în calculele pe minut.
- În Achiziții, fila Bilete nu a cerut comenzile. După schimbarea filei, singura citire periodică din următoarele 11 s a fost cea de comenzi.
- Testele locale au acoperit și citiri întârziate, recuperarea după erori, accesul revocat, separarea evenimentelor, selecția din altă pagină, alocări concurente și egalitatea statisticilor cu detaliul evenimentului. Comportamentul iOS în fundal, camera, Android și timpii reali de rețea la un eveniment necesită verificări pe dispozitive.

## Alegerea transportului

Nu am identificat în proiect un canal WebSocket sau SSE reutilizabil pentru Studio. Păstrăm HTTP pentru comenzile cu rezultat obligatoriu, polling adaptiv pentru liste și un ritm constant la punctele de lucru. Evităm un serviciu suplimentar de conexiuni persistente, distribuția între instanțe și reconectările pe mobil.

Dacă măsurătorile din exploatare arată multe puncte pe același eveniment cu răspunsuri identice sau nevoia de notificări sub 5 s, primul candidat este SSE pentru semnalarea unei modificări după commit. Ar trebui să transmită numai identitatea evenimentului și revizia, cu reautorizare la citire, reconectare și polling de rezervă. WebSocket ar avea sens dacă apare o cerință bidirecțională continuă. Niciun mesaj de pe un canal de actualizări nu ar autoriza intrarea sau predarea unui obiect.
