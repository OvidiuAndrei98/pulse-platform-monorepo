# SPOTTR v6 · Pini ancorați de teren

## Reproducerea cu date reale

Catalogul public de staging a returnat AFTER DARK și POOL PARTY ca două evenimente publicate, cu aceeași ancoră la 44.4256454 N, 26.1036792 E. Endpointul public de producție a răspuns 503 la verificare. Testul repetabil folosește ID-urile și coordonatele returnate de staging, registrul de selecție real și stări LIVE controlate.

| Rendererul documentului Expo Go în Chrome | Zoom 17,5 | Zoom 18,5 | Revenire la 17,5 |
| --- | ---: | ---: | ---: |
| v5 | 48,0 px | 48,0 px | 48,0 px |
| v6 | 79,7 px | 159,4 px | 79,7 px |

Pe v5, `localPinLayout.ts` calcula dispunerea în pixeli, `discoveryScene.ts` deplasa butonul după proiecție, iar straturile separate desenau linii către ancora canonică. În v6 am comparat vârfurile cu un marker MapLibre independent, la pozițiile geografice est și vest, inclusiv după rotire, înclinare și panare. Vârful a coincis cu referința la mai puțin de 1,25 px CSS. Atingerea fiecărui pin a deschis propriul card. LIVE și conturul au urmat evenimentul relevant.

La 45° de pitch în fixture, tap pe cerc a găsit pini individuali în jur de zoom 16,72 pe Next.js și Expo Web. Un nivel ceva mai larg îi grupează. Pragul este determinat de geometria proiectată și marja de 3 unități între comasare și separare. Bearing-ul, pitch-ul și lățimea badge-ului pot schimba nivelul util.

Geometria publică OpenStreetMap situează perechea în zona Piața Unirii/Bulevardul Dimitrie Cantemir. Deplasarea de 12 m nu traversează axul carosabilului principal verificat. Poziția estică rămâne la circa 10 m de acel ax. Marcajele sunt aproximări în vecinătatea ancorei, fără o incintă confirmată pentru această locație.

## Poziții și grupare

Alocarea are un buget de 12 m per pin. Ordinea este vest, est, nord, sud, apoi diagonale și o secvență deterministă în interior. Direcțiile aparțin terenului. Un eveniment care începe singur folosește coordonata canonică. După ce a primit un slot, îl păstrează cât timp rămâne activ contextul acelei hărți și acelui oraș, inclusiv prin filtre, reordonări și ieșirea din viewport. Locurile ascunse se păstrează pentru revenirea evenimentelor. O corecție a coordonatei eliberează slotul vechi.

Indexul de prezentare are o frunză per eventId, la poziția stabilă de afișare. Ierarhia se reconstruiește odată cu lista de date. Camera decide conform amprentei proiectate dacă cercul mai este necesar. Singurul decalaj în pixeli rămas la pin este corecția verticală din desenul SVG care aliniază vârful la coordonata proiectată. O grupare densă poate afișa cardurile complete când apropierea nu poate expune ținte utile. Datele evenimentului păstrează coordonata autoritară pentru adresă, distanțe, rutare și detalii.

## Predarea vizuală

v5 putea estompa cifra și conturul separat de corpul cercului. În MapLibre GL JS, actualizarea camerei putea și să aplice din nou opacitatea implicită a markerului peste opacitatea scrisă direct pe element. Acum corpul, cifra, conturul și LIVE împart aceeași opacitate, pe care scena o transmite prin `Marker.setOpacity`. În React Native, opacitatea se aplică grupului vizual complet. Pinii care converg își pierd vizibilitatea înainte să ajungă aproape în același loc. Ceasul de 200 ms avansează independent de cameră, iar inversarea păstrează poziția și opacitatea curente. Un cadru programat înaintea unei actualizări sincrone nu poate retrage proprietarul deja stabilizat. Numai reprezentarea activă oferă tap și focus.

## Fișiere și medii

- Alocare și coliziuni în `packages/app-core/src/maps/displaySlots.ts` și `discoveryMarkers.ts`. Predarea vizuală în `markerMotion.ts`.
- Proiecție DOM și opacitate în `packages/browser-core/src/maps/discoveryScene.ts`, `eventPin.ts` și `vectorMap.ts`. Eliminat `discoveryConnectors.ts`.
- Randare nativă în `apps/spottr-native/src/map/EventMapNative.tsx`, `MapCluster.tsx` și `IosEventPin.tsx`. Eliminat `NativeMapLinks.tsx`. Contextul sloturilor trece și prin adaptoarele Next.js, Expo Web și protocolul Expo Go.
- Modelul, ceasul și integrarea nativă au teste automate. Documentul Expo Go rulează în Chromium cu gesturi tactile emulate și un test de proiecție pentru perechea reală. Testele Next.js și Expo Web folosesc catalogul reprodus local.
- Randere instalate verificate în manifestele pachetelor locale: MapLibre GL JS 6.16.0 în Next.js, Expo Web și documentul Expo Go. MapLibre React Native 11.5.0 în aplicația nativă.

Au trecut 325 de teste app-core, 150 Next.js și 917 React Native, verificările TypeScript pentru aplicații și browser-core și verificarea dependențelor între pachete.

- `browser-map-ground-slots.cjs` a eșuat pe v5 și a trecut pe v6. Acoperă scara, panarea, rotirea, pitch-ul, alegerea ambelor evenimente, filtrarea și revenirea la cerc.
- `browser-map-markers.cjs` a trecut aserțiunile de pinch ținut pe loc și inversat, anvelopa comună, atingerea peste predare, focus, opt ținte individuale la zoom 20 într-un viewport de 560 × 900 și acces complet la 107 de evenimente. Runnerul Windows a raportat ulterior `CHROME_DID_NOT_EXIT`.
- `MAP_GROUND_QA=1 browser-map.cjs` și proba desktop au deschis cardurile perechii reale și au verificat pozițiile după schimbarea cardului cu tastatura. Configurațiile Chrome au fost 390 × 844 și 1280 × 900. Buildul Next.js a generat 59 de pagini și a terminat după reluare. În versiunea instalată, CLI-ul a semnalat o vulnerabilitate cunoscută.
- `MAP_LOCAL_QA=1 browser-map.cjs` a trecut pe Expo Web cu detalii, primul pas de checkout pentru două evenimente, revenire, panare, închidere întreruptă și filtrare 3 → 1 → 0. Cazul folosește date de test.
- `expo export --platform all` a terminat cu cod 0 pentru iOS, Android și web. Toate cele 16 teste ale adaptorului nativ au trecut și după introducerea perechii reale în fixture-ul care simulează camera nativă.

Captura locației reale este `apps/spottr-native/artifacts/map-v6-after-dark-pool-party.png`. Capturile aplicațiilor au sufixele `map-v6-mobile.png` și `map-v6-desktop.png`.

Mediul Windows nu are un iPhone sau Android fizic conectat. Nu am măsurat FPS, alinierea copiilor tranzitorii pe dispozitiv sau performanța WebView pe telefon. Fișierul video din secțiunea 2 a brief-ului nu era disponibil sub numele indicat. Cazul a fost reprodus în renderer cu coordonatele din staging.
