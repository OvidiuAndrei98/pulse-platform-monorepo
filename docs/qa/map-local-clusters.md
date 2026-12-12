# SPOTTR · Pini individuali și tranziții de cluster

## Cauzele reproduse

În implementarea anterioară, `createMarkerMotion` avansa tranziția cu diferența de zoom împărțită la 0,32 cât timp pinch-ul era activ. Cu degetele oprite, diferența devenea zero. Scena web programa următorul cadru de animație doar când harta ieșea din zoom. Testul pentru pinch ținut pe loc a eșuat pe acel cod după 200 ms, cu tranziția încă activă. Acest mecanism explică suprapunerea prelungită din înregistrarea de la 23:44.

Un alt mecanism reducea toate evenimentele de la coordonate identice la un singur marker. Selecția sau ultimul eveniment vizitat îi schimba identitatea vizuală și badge-ul LIVE. Cele două siluete desenate ofereau o singură țintă tactilă.

Pentru regresiile mai vechi, măsurătorile din înregistrarea de la 22:45 au arătat aproximativ 82 px liberi între formele roz. Vechea grupare folosea cadrul transparent de 64 × 80 și rezerva spațiu pentru badge inclusiv pe pinii obișnuiți. Reconstruirea grupurilor la fiecare proiecție permitea și migrarea membrilor între ramuri la zoom monoton. Corecția anterioară a introdus ierarhia geografică și coliziunea pe forma vizibilă. Am păstrat testele acestor cazuri.

În Next.js desktop, clickul pe pin actualiza ID-ul selectat, dar regula CSS de la 1024 px ascundea caruselul. Lățimea măsurată era zero și cardurile nu se montau. Deschiderea explicită de pe hartă afișează acum caruselul și rezervă spațiul pe baza dimensiunii măsurate.

## Reprezentarea pe hartă

- Catalogul filtrează eligibilitatea și deduplică după ID. Ancorele coincid numai la coordonate exacte. Ierarhia geografică se calculează pe catalog. O proiecție în viewport evaluează ramurile vizibile ale aceleiași ierarhii.
- Pentru un singur eveniment, vârful pinului rămâne la coordonata reală. Pentru două sau mai multe, fiecare ID are desen, nume accesibil, selecție și LIVE proprii. Un punct discret și câte o linie spre fiecare vârf arată ancora. Datele geografice, navigarea, detaliile și prețurile continuă să folosească evenimentul original.
- Pentru două petreceri se încearcă stânga–dreapta, pentru trei un evantai, apoi rânduri compacte. Layoutul folosește dimensiunile țintei de 44 unități logice, badge-ul la scara de text actuală, controalele, marginile, caruselul și vecinii. Refolosește locurile utilizabile după panare. Schimbarea selecției sau inversarea ordinii din răspunsul API păstrează asocierea dintre pin și locul lui.
- Pentru ancore distincte, un nod poate deveni cerc doar dacă punctele din acel nod împart o zonă de conflict. Nucleul corpului are 36 unități într-o țintă de 44, cu o marjă de stabilitate de 3 unități. Pentru o dispunere locală, evaluarea folosește amprentele la pozițiile finale. Într-un conflict rezidual între ramuri, atingerea oferă evenimentele din țintele realmente suprapuse.
- Când toate țintele de la aceeași adresă încap, ele apar automat. Dacă nu există o așezare utilizabilă, un cerc afișează numărul total și deschide caruselul local complet la aceeași poziție a camerei. Nu există un prag fix de opt petreceri. Un cerc cu ancore distincte verifică dacă apropierea camerei poate dezvălui mai multe ținte.
- Atingerea unui pin deschide propriul card. La aceeași adresă se păstrează caruselul local și se poate trece la vecin prin swipe. Selecția urmărește ID-ul în timpul zoomului și la revenirea din detalii. Închiderea completă restabilește bula generală.

## Mișcare și interacțiune

Schimbarea reprezentării declanșează o tranziție de 200 ms pe ceasul monoton. Camera continuă să proiecteze pozițiile în timpul gestului. La desfacere, cifra cercului se retrage în primele 50 ms, corpul în 100 ms. La reunire, numărul nou intră după 90 ms. O singură buclă de prezentare cere cadre până la final și când camera stă pe loc. Un nou eșantion al aceleiași ținte păstrează momentul de start.

Fiecare ramură predă simultan atingerea și accesibilitatea către reprezentarea care devine dominantă. La inversare, poziția, decalajul, opacitatea și etichetele pornesc din starea deja afișată. O atingere începută înainte de predare păstrează identitatea evenimentului. Filtrarea retrage imediat membrii excluși. La 3 → 1, pinul rămas își poate termina deplasarea către ancora reală. Reduce Motion aplică starea finală direct.

## Fișiere

| Zonă | Fișierele care implementează v5 |
| --- | --- |
| Geometrie locală, coliziuni și identitate | `packages/app-core/src/maps/discoveryMarkers.ts`, `localPinLayout.ts` |
| Ceas, inversare și predarea interacțiunii | `packages/app-core/src/maps/markerMotion.ts` |
| Markeri DOM și linii în MapLibre GL JS 6.16.0 | `packages/browser-core/src/maps/discoveryScene.ts`, `discoveryConnectors.ts`, `markers.ts`, `eventPin.ts`, `vectorMap.ts` |
| Integrare Next.js și Expo Web | `apps/pulse-app/src/components/EventsMapView.tsx`, `src/features/events/map/MapControls.tsx`, `VectorEventMap.tsx`, `eventMapCarousel.module.css`, `apps/spottr-native/src/map/VectorEventMap.web.tsx` |
| MapLibre React Native 11.5.0 | `apps/spottr-native/src/map/EventMapNative.tsx`, `NativeMapLinks.tsx`, `IosEventPin.tsx`, `MapCluster.tsx` |
| Spațiu rezervat controalelor, Expo Go, mesaje și paginare | `apps/spottr-native/src/map/EventsMapPanel.tsx`, `types.ts`, `EventMapExpoGo.tsx`, `webview/bridge.ts`, `webview/mapDocument.ts`, `apps/spottr-native/src/screens/DiscoveryScreen.tsx` |
| Teste | `packages/app-core/tests/map-markers.test.ts`, `marker-motion.test.ts`, `marker-motion-clock.test.ts`, scenariile `browser-map*.cjs` și testele de integrare din `apps/spottr-native/tests/` |

## Verificări

- Modelul comun verifică densități diferite, ancore identice, locații separate, ordine API, numărare, coliziuni și marja de stabilitate. Testele cu ceas controlat acoperă zoom rapid și lent, camera nemișcată, inversarea înainte și după predare, salturile peste niveluri, filtrarea și Reduce Motion.
- Documentul MapLibre folosit de Expo Go a fost executat în Chrome, cu două contacte tactile emulate. Tranziția s-a încheiat cu degetele ținute pe ecran. Am inversat reunirea în timpul mișcării. Am verificat și atingerea menținută peste predare, transferul focusului și eliminarea țintelor retrase.
- În același document am atins individual pinii din grupuri de 2, 3, 4, 5 și 8. Am verificat vârfurile, ancora și liniile inclusiv după rotire și înclinare, cu DPR 2. Pentru 107 evenimente colocate, o zonă utilă restrânsă a activat cercul, iar caruselul a primit toate cele 107 ID-uri într-o singură acțiune.
- Dovada vizuală se găsește în `apps/spottr-native/artifacts/map-v5-eight-events.png`, `map-v5-held-pinch.png` și `map-v5-pitched-links.png`.
- În Next.js și Expo Web, scenariul `MAP_LOCAL_QA=1 node apps/spottr-native/tests/browser-map.cjs` a verificat deschiderea caruselului local, prețurile diferite (47 și 54 RON), intrarea în primul pas de checkout și revenirea la același card. Au fost exercitate și închiderea întreruptă, selecția vecinului și filtrarea 3 → 1 → 0. Scenariul `MAP_PAGE_QA=1` a trecut în ambele aplicații cu 22 de ID-uri unice și a doua pagină întârziată.
- Au trecut suitele de unități pentru app-core (323), Next.js (150) și React Native (917), verificările TypeScript pentru cele trei și pentru browser-core, cele cinci teste de arhitectură și verificarea dependențelor între pachete.
- Exportul Expo a generat bundle-uri pentru iOS, Android și web. Exportul iOS a fost repetat pentru a include ultima modificare a atingerii menținute.
- Buildul de producție Next.js a generat 59 de pagini și a terminat cu cod 0 după reluare. CLI-ul a semnalat o vulnerabilitate cunoscută în versiunea instalată, 16.4.3. Pe acest build, `MAP_DESKTOP_QA=1` a verificat la 1280 × 900 că ambii pini deschid cardul propriu, cu LIVE și selecție corecte. Captura este în `apps/spottr-native/artifacts/next-map-v5-desktop.png`.
- În două probe Chrome separate, `browser-map-expo-go.cjs` și `browser-ios-map-live-pin.cjs`, aserțiunile UI au trecut, dar runnerul Windows a returnat cod 1 la închiderea Chrome (`CHROME_DID_NOT_EXIT`). Am verificat oprirea proceselor pentru acele profiluri. Scenariul extins cu pinch, accesibilitate și selecție pe același document Expo Go a terminat cu cod 0.

Testele de browser folosesc date locale simulate. Expo Go pe iPhone, aplicația instalată pe telefon fizic, ProMotion și citirea cu VoiceOver sau TalkBack rămân neverificate pe dispozitiv.
