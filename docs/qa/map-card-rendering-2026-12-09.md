# Cardurile hărții: umbră și colțuri — 9 decembrie 2026

Corecțiile sunt implementate în rendererul iOS și în cel comun Android/Expo Web, cu geometrie compatibilă și în Next. La cererea ulterioară a utilizatorului, opacitatea umbrei exterioare a fost redusă de la aproximativ 50% la 32%. Blurul de 14 px și deplasarea de 4 px rămân aceleași.

## A. Umbra tăiată

Cauza confirmată este `styles.tray.overflow = hidden` din `mapCarouselVisuals.tsx`. Cardul are un shell exterior pentru umbră și o mască separată pentru fotografie. Shell-ul și sloturile nu taie umbra, însă viewport-ul lor comun o taie. Caruselul randează o fereastră de sloturi absolute, fără FlatList/celule native virtualizate. Containerul exterior al hărții este suficient de mare în scenariul verificat.

Înainte de corecție, cardul avea doar 3 px liberi deasupra în viewport și 0 dedesubt. Verificarea nouă eșua pentru această cauză înaintea modificării.

Corecție: viewport-ul primește 26 px suplimentari deasupra și dedesubt, calculați din blur, offset și scara maximă de settle. Un stage interior compensează coordonatele. Clipping-ul orizontal și fereastra de randare rămân active. Fotografia continuă să fie decupată în masca ei; umbra nu primește acea mască.

În fixture-ul 390×844, cardul a rămas exact la x=30, y=590, 330×160, cu baza la 750 și distanța de 12 px față de navbar. Spațiul până la clipping este acum 29 px sus și 26 px jos. Stage-ul și spațiul adăugat sunt transparente și nu capturează apăsările hărții.

Testul separat de pixeli a ascuns temporar harta și navbar-ul într-un browser cu date simulate și a comparat aceeași scenă cu/fără umbră. Întunecarea maximă RGB în Expo Web și Next:

| Distanță de marginea fotografiei | -26 px | -10 px | -1 px | +1 px | +10 px | +26 px |
| --- | --- | --- | --- | --- | --- | --- |
| Întunecare | 0 | 1 | 13 | 32 | 9 | 0 |

Valorile negative sunt deasupra, cele pozitive dedesubt. Umbra este prezentă în afara cardului și se estompează înaintea limitei viewport-ului.

## B. Reflexul din colțuri

Compoziția existentă include un material nativ `expo-glass-effect` în spatele fotografiei și un rim separat, foarte subțire, deasupra ei. Nu există un shader de lumină sau segmente custom de colț. Sursa Expo instalată transmite radius/curve către efectul UIKit; nu a fost modificată.

Am identificat o incompatibilitate în rim: fotografia folosește `borderCurve: continuous`, iar rim-ul avea overflow vizibil. În sursa RN 0.88 instalată, acest caz cu border vizibil este desenat de `RCTAddContourEffectToLayer`, cu raze circulare și fără borderCurve. Masca continuă a părintelui poate decupa această geometrie diferită. Pentru un border uniform cu clipping, RN folosește CALayer și transmite cornerCurve. Acesta este un defect de compoziție confirmat prin cod; contribuția lui exactă la reflexul din captura fizică nu poate fi confirmată din Chromium.

Corecție nativă: rim-ul existent folosește clipping local, selectând traseul CALayer compatibil cu masca. Grosimea hairline, culoarea, raza și poziția lui sunt păstrate. Materialul glass nativ și squircle-ul iPhone rămân în compoziția existentă.

În browserul iPhone, CSS border-radius este circular chiar sub un clip-path squircle. Expo Web și Next desenează acum rim-ul existent pe un singur traseu SVG continuu din aceeași familie geometrică ca masca, cu inset de jumătate de pixel pentru stroke-ul de 1 px. Nu s-au adăugat straturi care captează interacțiuni și nu s-a modificat geometria fotografiei.

Testul Chromium la DPR 3 verifică 627 de puncte pe întreg perimetrul, incluzând toate cele opt racordări, pe fundaluri #303030 și #c4c4c4. Niciun punct nu pierde rim-ul după corecție. Referința CSS anterioară de 1 px a trecut și ea pragul de vizibilitate al acestui test; nu raportăm acest rezultat drept reproducere a întreruperii native de 1/3 pt sau validare a reflexului UIKit.

## Fișiere atinse în această intervenție

- `apps/spottr-native/src/map/mapCarouselVisuals.tsx`: spațiu calculat pentru umbră, stage transparent, umbră 32%, traseul nativ al rim-ului.
- `apps/spottr-native/src/map/MapEventsCarouselIOS.tsx`: viewport extins și coordonate compensate, cu gesturile existente.
- `apps/spottr-native/src/map/MapEventsCarousel.tsx`: aceeași corecție de viewport și rim SVG pentru browser iPhone.
- `apps/pulse-app/src/features/events/map/MapEventsCarousel.tsx`: rim continuu pentru browser iPhone.
- `apps/pulse-app/src/features/events/map/eventMapCarousel.module.css`: umbră 32% și poziționarea rim-ului SVG. Next avea deja clipping vertical vizibil.
- `apps/spottr-native/tests/browser-map.cjs`, `map-card-rendering.cjs`: verificări de randare și păstrarea punctului de test al interactivității la cadrul vizual al cardurilor, nu la noua zonă pentru umbră.

Geometria comună de prezentare, fizica gesturilor, logica pinilor/clusterelor și fereastra de sloturi nu au fost modificate. Modificările preexistente din checkout, LIVE, navbar și profil sunt păstrate.

## Verificări executate efectiv

Node 24.18.0, local, API și geolocație simulate. Browserele folosesc MapLibre și rendererul real.

| Verificare | Comandă | Rezultat |
| --- | --- | --- |
| Tipuri native | Din native: `node node_modules/typescript/bin/tsc --noEmit` | Trecut |
| Tipuri Next | `node node_modules/typescript/bin/tsc --noEmit -p apps/pulse-app/tsconfig.json` | Trecut |
| Hartă/gesturi native cu fixture-uri | Din native: `node --import tsx --test tests/map*.test.ts` | 30 trecute, 0 eșuate, 0 omise |
| Export Expo Web | Din native: `node node_modules/expo/bin/cli export --platform web --output-dir dist` | Trecut |
| Flux complet Expo Web | `node apps/spottr-native/tests/browser-map.cjs` | Trecut |
| Flux complet Next | Aceeași comandă cu `MAP_TEST_URL=http://127.0.0.1:8084` | Trecut |
| Fotografii și tranziții, ambele variante | Fluxul map cu `MAP_COVER_QA=1` | Trecut: aspecte de fotografie diferite, 25/50/75%, deschidere, închidere, overshoot și inversări rapide; gap maxim observat 0,01 px |
| Randare separată A/B, ambele variante | Fluxul map cu `MAP_RENDERING_QA=1` | Trecut: pixeli umbră, transparență/interactivitate, 32% opacitate, 627 puncte rim pe fundaluri luminoase/întunecate, primul/mijlocul/ultimul card, swipe, morph și selectarea altui pin |
| Arhitectură | `node tools/check-architecture.cjs` | OK, 817 fișiere |
| Whitespace | `git diff --check` pe fișierele afectate | OK |

Loguri locale: `.dev/map-card-{expo,next}-{full,cover,render}.log`. Capturi în `apps/spottr-native/artifacts/`: `expo-map-rendering-before-*`, `next-map-rendering-before-*`, `expo-map-rendering-after-*`, `next-map-rendering-after-*`. Sufixele `shadow`, `rim-dark` și `rim-bright` sunt probe izolate de randare; celelalte arată interfața normală.

## Verificări rămase

Nu este disponibil un iPhone fizic sau un runtime iOS/Android pe acest host Windows. Liquid Glass nativ, toate racordările continue în UIKit și gesturile fizice nu sunt validate de Chrome, de un user agent iPhone sau de fixture-urile native. Nu s-a făcut un build iOS/Android instalat, commit, push ori deployment.

Pe iPhone, după Reload, se verifică fiecare colț cu Reduce Transparency activat/dezactivat, pe primul/mijlocul/ultimul card și pe fotografii luminoase/întunecate; apoi swipe, închidere/redeschidere și selectarea altui pin. Pe Android se verifică umbra și colțurile circulare. Dacă întreruperea reflexului nativ persistă, următorul pas este compararea materialului nativ separat de rim pe același dispozitiv; nu se introduce un contur suplimentar pentru a masca problema.
