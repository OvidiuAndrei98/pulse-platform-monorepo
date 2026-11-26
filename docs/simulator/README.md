# Simulatorul local SPOTTR

Instrument intern pentru petreceri și un ecosistem activ de test, cu până la **5.000 de participanți**, 10 organizatori, grupuri permanente de maximum 8 persoane și două scanere autentificate. Consola și CLI-ul folosesc același motor Go și aceeași configurație JSON. Nu este o funcție publică.

## Pornire pe Windows

Din rădăcina proiectului, în primul terminal:

```powershell
task simulator
```

În alt terminal:

```powershell
task simulator:open
```

Se deschide panoul local autentificat: alege scenariul, **Pregătește → Pornește → Raport → Curăță**. Pentru început folosește Smoke test, apoi Petrecere cu sute de persoane. Numărul de participanți și cel de actori activi simultan sunt setări diferite.

Fără Task în PATH, echivalentele sunt:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File tools/spottr-simulator.ps1 serve
powershell.exe -NoProfile -ExecutionPolicy Bypass -File tools/spottr-simulator.ps1 open
```

Necesită Go și PostgreSQL instalate local. Scriptul găsește instalările mise Go și `Program Files/PostgreSQL`; pentru altă instalare setează `SPOTTR_PG_BIN`. Nu descarcă servicii, nu folosește Docker/AWS și nu citește baza din `.env`.

Porturi: consolă **8090**, API **8091**, PostgreSQL **55437**. Dacă acestea sunt ocupate, nu opri alte servicii. Porturile utilizatorului **8081 și 8082 rămân neatinse**. Datele, cheia consolei și rapoartele stau în `api/.tmp/night-simulator/`, ignorat de Git. La prima pornire se creează un cluster PostgreSQL separat și se aplică migrările în acea bază.

## Telefon / aplicația reală

Pentru iPhone pe același Wi-Fi, poți păstra API-ul pe loopback și porni preview-ul separat:

```powershell
task simulator
task simulator:open
task simulator:native
```

Ultima comandă pornește o sesiune Expo separată pe primul port liber de la **8083**. Preview-ul verifică markerul simulatorului înainte de pornire, generează o cheie temporară distinctă de cheia consolei și transportă API-ul, diagnosticele și plata simulată prin aceeași conexiune ca aplicația. Scanează QR-ul acestei sesiuni. Nu folosi QR-ul sesiunii tale obișnuite de pe 8081/8082: aceasta continuă să folosească API-ul ei. Accesul LAN depinde de rețea și de permisiunile firewall deja existente; instrumentul nu schimbă automat firewallul.

Dacă Safari pe iPhone nu poate deschide `http://IP-PC:PORT-EXPO/status`, conexiunea LAN nu ajunge la Metro. Oprește numai preview-ul simulatorului cu Ctrl+C și alege explicit tunelul:

```powershell
task simulator:native -- -Tunnel
```

Acesta folosește Expo/ngrok și expune pachetul aplicației și API-ul de test prin linkul proiectului. Nu pornește automat un tunel la eșecul LAN. Consola `8090` și fișierele sesiunii nu sunt proxy-ate. Bridge-ul refuză upstreamuri publice, cere identificarea serverului izolat, păstrează JWT-ul și limitele de metodă/rută și exclude cookie-urile și headerele private ale runnerului. Linkul trebuie tratat ca link de dezvoltare și închis după test; nu reprezintă o instalare finală sau hosting de producție. API-ul nu are nevoie de acces direct de la telefon la portul `8091`. `task simulator -- -Lan` rămâne disponibil dacă vrei explicit și API-ul accesibil în LAN.

Pentru Next.js:

```powershell
task simulator:web
```

Se deschide la `http://localhost:8094`, cu cache separat `.next-simulator`, fără să repornească Next-ul utilizatorului. Autentifică-te cu **Participant** din panou. Același panou oferă contul Admin și Gate 1 / Gate 2 pentru această bază de test.

Plățile de volum folosesc un procesator **simulat local**, în spatele handlerelor reale de rezervare și emitere. În sesiunea Expo pornită de script, plata se deschide într-o fereastră marcată „SIMULATOR IZOLAT · FĂRĂ BANI REALI”. Confirmă și închide fereastra pentru verificarea serverului. Adapterul cere simultan variabila explicită `EXPO_PUBLIC_SPOTTR_SIMULATOR=1`, un API local/privat și markerul serverului; o sesiune normală continuă să folosească Stripe. Nu pretinde că această fereastră verifică PaymentSheet, Apple Pay sau 3DS.

## Total — ecosistem activ

În panou alege **Total — ecosistem activ**. Implicit: **64 participanți, 3 organizatori**, maximum 8 operațiuni concurente și **durată 0**, adică rulează până apeși **Oprește și verifică**. Poți configura până la 5.000 de participanți și 10 organizatori. Grupurile respectă limita reală de 8 membri. Numărul total de conturi nu mărește automat concurența: de exemplu, poți pregăti 1.000 de participanți și păstra 8–20 de operațiuni simultane. Pregătirea și autentificarea conturilor cresc cu populația; pentru Total cu mulți participanți folosește durata 0.

După Pregătește, intră cu Participant și apasă Pornește. Boții își acceptă invitațiile, propun ieșiri, răspund direct, cumpără și acceptă bilete oferite, discută și scanează. Poți accepta invitațiile lor sau crea tu un grup cu prietenii virtuali: aceștia acceptă și răspund și acolo. Răspunsurile text sunt reguli și replici de test potrivite contextului, nu conversație AI liberă. Boții nu controlează contul Participant și nu îi scanează biletul personal.

Organizatorii creează și publică evenimente noi periodic, publică postări și cumpără promovări prin providerul local. Traficul continuă între publicări. Sunt exercitate și pachetul offline cu retry, garderoba cu confirmarea clientului, favorite, feed, notificări, profilul, loginul API și refuzurile de permisiuni. Butoanele din **Interacționează cu simularea** cer acțiuni suplimentare prin API; coada este limitată la 16 comenzi. Pauza suspendă deciziile următoare, nu ceasul și rezervările.

Panoul arată activitatea recentă, rezultatele reale din DB și acoperirea: **Executat / Erori / Neexecutat / Necesită test separat**. O acțiune reușită nu certifică toate variantele funcției. Stripe extern, S3, push, furnizorii fiscali și gesturile/camera/biometria rămân teste separate. Imaginile sunt fixture-uri locale cu proprietarul corect, nu încărcări S3 pretins reușite. Logoutul API verifică accesul anonim și reautentificarea; nu certifică ștergerea tokenului din interfața mobilă.

Seed-ul păstrează secvențele pseudoaleatorii ale rolurilor. Timpii HTTP, intervențiile testerului, ID-urile și ordinea dintre workeri nu sunt un replay determinist integral. Configurația, operațiunile, erorile și activitatea recentă sunt în raport. Panoul afișează fiecare participant autentificat și separă autentificarea, pregătirea grupurilor și traficul efectiv. Închiderea consolei oprește lucrul prin watchdog după două minute fără heartbeat; această marjă tolerează timerele încetinite ale unui tab în fundal. Revenirea în tab trimite imediat un heartbeat. Ctrl+C la server întrerupe rularea. Pentru reconciliere normală folosește Oprește și verifică. Curățarea rămâne explicită și exact pentru datele rulării, inclusiv evenimentele create ulterior și garderoba fictivă.

CLI: `task simulator:run -- --preset total --people 300`. Numărul de organizatori poate fi schimbat în configurația JSON prin `organizers`. API-ul simulatorului trebuie repornit după actualizarea codului; sesiunea Expo separată poate rămâne deschisă.

## Conturile de test

După Pregătește, panoul afișează automat conturile, inclusiv dacă pregătirea s-a făcut din alt tab sau din CLI. Participant este contul pentru Friends, grupuri și bilete; Gate 1 / Gate 2 sunt pentru scanare, iar Admin de test este pentru rapoartele de erori. La Curăță, credentialele dispar. Dacă o rulare veche a fost recuperată fără parola din memorie, panoul explică explicit de ce nu o poate afișa.

Noile rulări folosesc `tu@spottr.test` / `Spottr123!` pentru Participant, `ana@spottr.test`, `mihai@spottr.test`, `daria@spottr.test` și adrese scurte pentru ceilalți actori. Parola comună este exclusiv pentru conturile fictive din baza izolată, verificată prin autentificarea reală. Conturile și grupurile unei rulări deja pornite nu sunt redenumite.

În modul interactiv alegi 4 sau 8 participanți, capacitatea de bilete și durata (implicit 30 minute). Setările pentru model de trafic/concurență sunt ascunse fiindcă nu controlează acest parcurs. După pregătire intri pe telefon cu Participant și apeși Pornește în panou pentru a activa boturile.

## Mod interactiv: tu și prietenii virtuali

1. Alege „Tu + prietenii virtuali”, 4 persoane pentru tine + Ana, Mihai și Daria sau 8 pentru încă patru invitați.
2. Pregătește, pornește și intră în aplicația de test cu contul Participant. Panoul îți spune pasul așteptat.
3. Creează grupul, invită prietenii fixture și distribuie SIM Party 1. Boturile acceptă invitațiile; simplul Share nu creează ieșirea.
4. Propune ieșirea din mesajul distribuit. Ana și Mihai răspund da, Daria nu; răspunsul tău rămâne al tău. Autorul, ora și identitatea mesajului sursă se verifică separat.
5. Ana cumpără pentru ea. Mihai cumpără pentru el și îți oferă un bilet. Tu accepți cadoul în aplicație; acesta nu răspunde automat în locul tău.
6. Boturile scanează numai biletele lor. Pentru camera fizică intră cu Gate 1 și scanează QR-ul dedicat afișat în consolă. Nu este QR-ul biletului tău personal.
7. Revino la Participant, apasă „Încheie evenimentul de test” în panou, apoi propune SIM Party 2 în **același grup**. Se schimbă numai timpul fixture-ului deținut de rulare; nu ceasul sistemului. Conversația continuă.

Pauza oprește următoarele decizii ale boturilor. Nu îngheață expirarea rezervărilor sau timpul aplicației. În modul interactiv, boturile nu pretind că au răspuns în numele testerului.

## CLI și configurații

```powershell
task simulator:run -- --preset smoke
task simulator:cleanup
task simulator:run -- --preset party --people 300 --concurrency 20
task simulator:report
task simulator:cleanup
task simulator:run -- --preset regression
```

`task simulator:stop` oprește lucrul nou, așteaptă închiderea cererilor și încearcă reconcilierea confirmărilor deja primite. O rulare întreruptă nu devine PASS. Raportul se salvează înainte de cleanup. După oprirea brutală/restart se recuperează manifestul și raportul ca rulare întreruptă; parolele temporare nu sunt restaurate. Curăță înainte să pregătești altă rulare.

Preseturi: `total`, `interactive`, `smoke`, `party`, `flash-sale`, `entry`, `incidents`, `regression`. `entry` include pregătirea/cumpărarea prin API înainte de scanare; nu injectează bilete cumpărate în baza de date. `regression` include cumpărare pentru sine + prieten, acceptarea cadoului și o a doua ieșire în grupul existent.

Pentru setări complete:

```powershell
task simulator:run -- --config ../docs/simulator/arrival-rate.json
```

Calea de configurație este relativă la directorul `api`, unde rulează executabilul. Aceleași câmpuri există în panou. O valoare pozitivă pentru `durationSeconds` este **termenul maxim al rulării**, inclusiv pregătirea autentificărilor și grupurilor. Scenariile de parcurs pot termina mai devreme; `total` continuă acțiunile și acceptă valoarea 0 pentru rulare până la oprirea explicită.

`concurrent-actors` limitează parcursurile active; nu înseamnă același număr de requesturi simultane. `arrival-rate` programează începuturi de parcursuri pe minut și raportează explicit sosirile omise dacă toate sloturile sunt ocupate. Limitele reale ale aplicației rămân active; 429 respectă Retry-After, iar depășirea limitei produce INCOMPLETE, nu succes fals. Actorii locali au IP-uri virtuale din intervalul de benchmark 198.18.0.0/15, autorizate numai prin transportul privat al runnerului; nu sunt IP-uri reale de telefoane.

## Incidente și admin

Incidente disponibile: plată refuzată, confirmare întârziată/repetată, două validatoare pe același QR, scanare fără drept, refetch după conexiune HTTP nouă și retransmiterea aceluiași mesaj după ignorarea confirmării. Ultimele două testează identitatea/idempotenta API, **nu** pierderea reală a internetului sau comportamentul offline al UI. Se pot selecta înaintea rulării sau injecta pentru următorul pas compatibil. Raportul nu trece dacă incidentul cerut nu a fost executat.

Erorile neașteptate și „Marchează un bug observat” ajung în **Application errors din adminul bazei de test**, prin store-ul existent, cu `runId`, `scenario`, `step`. Aceste câmpuri sunt adăugate de server; ingestia publică nu acceptă provenance inventat de client. Repetările aceluiași pas sunt limitate. Refuzurile așteptate nu poluează adminul. Rapoartele rămân după cleanup și au regulile de retenție ale diagnosticelor; nu sunt copiate în adminul producției.

Cererile întrerupte de anularea întregii rulări sunt numărate separat în `cancelledRequests` și coloana „Anulate la oprire”, inclusiv când răspunsul HTTP 200 începuse deja să vină. Acestea nu reprezintă acțiuni reușite sau erori neașteptate ale aplicației. Timeouturile individuale și răspunsurile invalide cât rularea este activă rămân erori. Rapoartele istorice nu sunt rescrise retrospectiv. Pornirea unei a doua instanțe pe porturile ocupate nu mai înlocuiește fișierul privat de acces al serverului activ.

Cleanup verifică întregul manifest, șterge numai identificatorii rulării și refuză un grup cu membri din afara ei. Nu folosește TRUNCATE/DROP. Nu exportă parole, JWT-uri, hashuri QR ori linkuri-capabilitate în raport. Păstrează confidențial fișierele private ale sesiunii.

## Verificat efectiv / limite

Rularea [Total cu 1.000 de participanți](verified-total-1000-2026-11-17.json) a trecut cu 3 organizatori și 8 operațiuni concurente: 23.932 de cereri HTTP, 126 de grupuri, 579 de bilete emise, 96 scanate, zero erori neașteptate și zero comenzi de plată pendinte. Testul a durat aproximativ 3 minute și a inclus cele șapte incidente. Limita de configurare de 5.000 a trecut validarea API, verificarea formularului în Chrome și verificarea împărțirii în grupuri; nu reprezintă o rulare executată cu 5.000 sau o certificare a capacității AWS. Pregătirea a păstrat autentificările bcrypt și invitațiile reale, fără tokenuri injectate pentru a scurta testul.

Rularea extinsă a utilizatorului `42a7c865-6790-4488-8ccc-4f88791c9871` (2.000 de participanți, 100 operațiuni concurente) a înregistrat la final 406.066 de cereri, 14.529 de bilete emise și 905 scanate. Rezultatul a fost FAIL: cinci erori critice de client fără stack, două răspunsuri 503 raportate de client și timeout la retry-ul de oprire al providerului simulat. Propunerile au atins protecția API de 30/oră/cont; nu este o limită a numărului total de utilizatori. Acest volum nu certifică latența de producție: p95 pentru propuneri a ajuns la aproximativ 4 secunde pe PC-ul comun generator/API/DB. Cauza erorilor critice nu este demonstrată de mesajele generice păstrate.

Retry-ul la oprire a fost corectat să retrimită doar confirmările plătite care încă nu au fost acceptate de handler. Nu mai retrimite toate plățile deja procesate din istoricul sesiunii. Testul de regresie verifică 15.000 de rezultate deja confirmate, continuarea după un eșec și păstrarea testului explicit de confirmare duplicată; integrarea QA verifică în continuare cumpărarea, cadourile, scanarea și reconcilierea reală din PostgreSQL. Rularea extinsă anterioară nu este reclasificată drept PASS.

Vezi și [rularea Total cu 128 de participanți și 10 organizatori](verified-total-128-10-2026-11-17.json): PASS, 5.207 cereri HTTP, 63 de evenimente, 17 grupuri, 91 de bilete emise și 49 scanate, zero erori neașteptate și zero comenzi de plată pendinte la reconciliere. Au fost injectate șapte incidente: refuz de plată, confirmare întârziată/repetată, scanare duplicată, acces fără permisiune, reconnect și confirmare de mesaj ignorată. Aceste rezultate provin din handler-ele reale și PostgreSQL local; providerul extern de plată este simulat. Testele verifică și acceptarea invitațiilor într-un grup creat de operator, răspunsul botului, oprirea din pauză și reutilizarea ieșirii pentru aceeași seară. Chrome a verificat comenzile și layoutul consolei cu fixture-uri HTTP; acest test al consolei nu este un parcurs UI complet prin aplicație.

Vezi [rezultatul cu 300 de persoane](verified-300-2026-11-16.json). Pe PC-ul local: 300 parcursuri, vârf 20 actori activi, 38 grupuri, 2.819 cereri de produs (834 setup + 1.985 trafic), 234 bilete emise și scanate, 24 checkouturi abandonate închise, zero comenzi pendinte, zero erori neașteptate. Durată totală: aproximativ 69,6 secunde. Plățile au fost simulate extern; stocul, destinatarii, emiterea și scanarea au folosit codul real.

Testele Go verifică flow-ul interactiv printr-un operator HTTP automat, toate incidentele listate, flash-sale, cadouri, a doua ieșire, accesul real la erori în admin, izolarea bazei și a procesatorului, autentificarea consolei și cleanup. Testele TypeScript verifică provenance-ul sigur în parserul utilizat de ambele adminuri și izolarea adaptorului de plată/loginului de test. Chrome headless a verificat consola desktop/mobil (prepare/start/report/marker/cleanup) și, separat, evenimentele fixture, loginul prin formular și ruta grupurilor în React Native Web și Next.js. Nu au fost interceptate sau simulate răspunsurile API în aceste verificări UI.

Nu sunt validate automat aici: camera fizică, layoutul/gesturile pe iPhone, Stripe PaymentSheet/3DS, procesarea banilor în sandbox/live, offline hardware, livrarea SMTP/push, facturarea externă, refundul și toate celelalte dashboarduri. Zonele API care nu sunt conectate în serverul izolat răspund explicit 501. Nu există simulare de succes pentru ele.

Runnerul este Go, nu k6: păstrează starea conturilor/grupurilor și poate aștepta acțiunile telefonului fără un al doilea motor. Configurația și măsurătorile separă sosirile, actorii, cererile și rezultatele. p50/p95/p99 sunt latențe HTTP locale și nu includ pauzele de gândire; webhookurile livrate direct handlerului sunt în afara contorului cererilor de produs. Generatorul, API-ul și PostgreSQL împart PC-ul: cifrele nu certifică AWS, FPS ori capacitate de producție.

Pentru testele Go cu baza pornită:

```powershell
$env:SPOTTR_SIMULATOR_INTEGRATION='1'
cd api
go test ./internal/simulator ./internal/diagnostics ./internal/payments -count=1
```

Fără variabila de opt-in, integrarea PostgreSQL este omisă explicit. Consola poate fi verificată cu `node tools/simulator-browser-test.cjs` când nu există altă rulare pregătită. Niciun test nu face deploy.
