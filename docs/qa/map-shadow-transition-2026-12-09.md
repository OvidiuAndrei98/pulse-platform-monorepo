# Tranziția umbrei caruselului de pe hartă

## Reglaj ulterior cerut de utilizator

Opacitatea maximă a fost redusă relativ cu 10%: **32% → 28,8%**, în `mapCarouselVisuals.tsx` și `eventMapCarousel.module.css`. Blurul de 14 px, offsetul de 4 px și curba de tranziție rămân cele de mai jos. Valorile de 32% din raport descriu verificarea inițială, anterioară acestui reglaj.

Exportul Expo Web a fost reconstruit. Verificările Chrome de randare și de tranziție au trecut pe Next și Expo Web: închis, held drag, anulare, inversare, redeschidere, clipping și contur. Noua probă de pixeli măsoară deasupra/sub suprafață **0/0 închis, 6/16 intermediar, 11/29 deschis**, cu interiorul și marginea viewportului la zero. Loguri: `.dev/map-shadow-soften-{next,expo}.log` și `.dev/map-shadow-soften-render-{next,expo}.log`.

Aserțiunile de culoare acceptă rotunjirea normală a canalului alfa la 8 biți de către optimizatorul CSS (0,288 poate fi serializat 0,286). Testul temporal așteaptă acum încărcarea/decodarea și randarea fotografiei fixture înainte să măsoare tapul; rulările anterioare nu surprinseseră cadrele intermediare. Aserțiunile de sincronizare și gesturi au fost păstrate.

## Cauză și corecție

Umbra suplimentară era declarată permanent pe `materialFrame`: `boxShadow: 0 4px 14px rgba(0,0,0,.32)`, atât în stilurile React Native, cât și în CSS-ul Next. Wrapperul rămânea vizibil pe tot parcursul transformării, inclusiv în starea închisă. Cardurile vecine aveau alte straturi de umbră, la intensitate completă înainte de aplicarea reveal-ului slotului.

Reproducerea Chrome a confirmat pe **Next și Expo Web**, înaintea corecției: bula avea înălțime 44 px, fotografia avea opacitate 0, iar wrapperul păstra umbra de 32% cu opacitate 1. Capturi: `apps/spottr-native/artifacts/{next,expo}-map-shadow-before-closed.png`. Noul scenariu a eșuat cu `actual: 1, expected: 0` pentru umbra bulei închise.

Conturul și materialul sunt separate. Materialul web păstrează blurul, gradientul, borderul și reflexiile/inset shadow existente. `GlassSurface.ios.tsx` are deja `boxShadow: none`, `shadowOpacity: 0`, `elevation: 0`; acest fișier și proprietățile Liquid Glass nu au fost modificate. Nu atribuim umbrei aplicației eventuale efecte interne UIKit neverificate pe dispozitiv.

Corecția adaugă în prezentarea comună `shadowOpacity = smoothstep(.10, .90, artworkOpacity)`. Fotografia are deja un suport solid, astfel că `artworkOpacity` reprezintă opacizarea suprafeței existente. Factorul este limitat la 0–1, inclusiv la overshoot. Umbra de 32% rămâne neschimbată; este compusă cu opacitatea noului strat separat.

Wrapperul materialului nu mai desenează umbra. Un copil transparent, neinteractiv, fără conținut și în afara măștii fotografiei o desenează cu aceleași dimensiuni, rază și transformare. Straturile vecine folosesc același factor. Materialul, fotografia, textele și conturul nu primesc opacity comun. Pe iOS se folosește interpolarea existentă a aceluiași `Animated.Value`; Reanimated și Motion folosesc prezentarea comună. Nu există timer, delay, animație independentă sau pornire în callback-ul de final.

## Fișiere modificate pentru această cerere

- `packages/app-core/src/events/map/carouselGestures.ts`: factorul umbrei, fără schimbarea valorilor existente.
- `apps/spottr-native/src/map/mapCarouselVisuals.tsx`: eliminarea umbrei fixe de pe wrapper; stilul umbrei rămâne 32% / 14 px / 4 px.
- `apps/spottr-native/src/map/MapEventsCarouselIOS.tsx`: interpolare și straturi separate pentru iOS, cu `borderCurve: continuous` existent.
- `apps/spottr-native/src/map/MapEventsCarousel.tsx`: straturi separate pentru Reanimated/Expo Web/Android.
- `apps/pulse-app/src/features/events/map/MapEventsCarousel.tsx` și `eventMapCarousel.module.css`: aceeași corecție în Next.
- `packages/app-core/tests/carousel-gestures.test.ts`: regresie pentru transparență, valori intermediare, inversare și overshoot.
- `apps/spottr-native/tests/map-shadow-transition.cjs` și `browser-map.cjs`: scenariu Chrome și probe de pixeli/cadre, activate prin `MAP_SHADOW_QA=1`; `MAP_SHADOW_IPHONE=1` verifică varianta web iPhone.

Modificările au fost comparate cu o copie a working tree-ului de la începutul cererii, nu cu HEAD-ul care include și alte lucrări în desfășurare. Nu s-au schimbat poziționarea, viewportul, paddingul, fizica gesturilor, logica pinilor/clusterelor sau controalele hărții.

## Verificări executate

Node 24.18.0, local. Browserele folosesc rendererul real și MapLibre, cu evenimente/API/geolocație fictive. Next a rulat pe `127.0.0.1:8084`; Expo Web din exportul reconstruit, servit de harness. Porturile utilizatorului nu au fost gestionate.

| Verificare | Rezultat |
| --- | --- |
| Reproducere înaintea fixului, Next și Expo Web | Eșec confirmat: umbră activă pe bula închisă |
| Test comun înainte/după fix | Inițial 12 trecute + regresia nouă eșuată; după fix toate cele 13 trecute |
| Teste native existente `node --import tsx --test tests/map*.test.ts` | 30 trecute, 0 eșuate/omise; fixture-uri, fără dispozitiv |
| TypeScript native și Next, cu configurațiile fiecărei aplicații | Trecut |
| Export Expo Web | Trecut, 3.936 module |
| Arhitectură | Trecut, 817 fișiere sursă |
| Audit numeric față de baseline | 1.464 cadre, toate valorile anterioare de geometrie/crop/material/text/settle identice; include reduced motion, limite și input invalid |
| Scenariul nou de umbră | Trecut Next standard + Next/Expo Web cu varianta web iPhone |
| Flux complet `browser-map.cjs`, ambele aplicații | Trecut: tap, swipe/peek, axis lock, restaurare selecție, anulare, handoff, controale hartă, responsive, reduced motion/transparency |
| `MAP_COVER_QA=1`, ambele aplicații | Trecut: fotografii late/înalte, held 25/50/75%, overshoot și inversări; gap maxim observat 0,01 px |
| `MAP_RENDERING_QA=1`, ambele aplicații | Trecut: clipping, fade-ul umbrei și 627 puncte ale conturului pe fundal întunecat și luminos, DPR 3 |
| Sintaxă scenariu nou și `git diff --check` pe fișierele atinse | Trecut |

Scenariul nou verifică tap de deschidere, închidere prin Escape și gest, drag lent cu pauze, valori stabile cât gestul este ținut, anulare la opacitate intermediară, inversarea deschiderii, redeschiderea în timpul închiderii, lipsa unui fade rămas după repaus, swipe pe următorul card și geometria originală. Întreruperile sunt declanșate în browser în cadrele intermediare; dragul folosește touch events CDP. Cadrele compară simultan opacitatea umbrei cu opacitatea suprafeței, nu doar stările finale.

Proba raster compară rendererul cu/fără **numai straturile umbrei adăugate**, pe fundal uniform; materialul și conturul rămân prezente. Rezultate identice pe Next și Expo Web, diferență de intensitate pe canal RGB:

| Stare | Deasupra suprafeței | Sub suprafață | În interior | La marginea viewportului |
| --- | --- | --- | --- | --- |
| Închis | 0 | 0 | 0 | 0 |
| Intermediar | 8 | 18 | 0 | 0 |
| Deschis | 13 | 32 | 0 | 0 |

Umbra nu întunecă interiorul și nu produce bandă pe lățimea caruselului. Aspectele închis/intermediar/deschis au fost inspectate în capturi. Forma și rim-ul web iPhone au rămas cele existente; verificarea Chromium nu certifică reflexiile UIKit.

Loguri: `.dev/map-shadow-*.log`. Cadre și capturi: `apps/spottr-native/artifacts/{next,expo}-map-shadow-*`. Audit numeric: `.dev/map-shadow-geometry-audit.cjs`. Prima pornire Chrome/Next a necesitat reluare după compilarea rutei; loaderul TS a necesitat rulare în afara sandboxului Windows. Sunt raportate drept trecute doar rulările finalizate cu succes.

## Limită de verificare

Nu există aici un runtime iOS/Android sau un telefon controlabil. Nu s-au executat un build nativ instalat ori verificarea fizică Liquid Glass. Pe iPhone rămâne verificarea aceleiași secvențe de gesturi și a materialului nativ, inclusiv Reduce Transparency. Nu s-a făcut commit, push sau deployment.
