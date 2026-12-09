# Pini LIVE și clustere — 9 decembrie 2026

## Rezultatul final

Pinii și clusterele folosesc aceeași familie vizuală în native iOS/Android, documentul WebView pentru Expo Go, Expo Web și Next.js. Forma vectorială roz existentă pe iOS a fost păstrată și partajată cu celelalte renderere.

La corecția explicită a utilizatorului, logica originală a clusterelor a fost restaurată. `packages/app-core/src/maps/geometry.ts` este identic cu versiunea anterioară intervenției. Sunt păstrate pragurile originale, apartenența și ordinea evenimentelor, zoomul la apăsare și desfacerea radială a evenimentelor apropiate/suprapuse peste zoom 17. Nu există noul traseu de deschidere a caruselului pentru un cluster și nu se folosește un algoritm nou de extindere.

## Modificări vizuale

- Pinul obișnuit păstrează forma și culoarea roz, fără pulsație.
- Pinul live are eticheta permanentă `LIVE`, centrată deasupra, cu fundal vișiniu și text alb. Eticheta face parte din ținta de apăsare.
- Selecția folosește conturul alb fin al aceleiași forme; rămâne independentă de live. Actualizarea selecției nu recreează nodul sau animațiile aurei.
- Aura folosește aceeași geometrie vectorială, cu lumină interioară, propagare difuză și glow discret între pulsații. Ciclul este de 2,2 secunde. Corpul pinului nu pulsează prin scalare.
- Cadrul tactil fix include eticheta și aura. Offsetul este calculat pentru a păstra vârful vizibil la coordonata geografică anterioară.
- Clusterul are suprafață închisă cu tentă vișinie, contur roz discret, reflex superior, un singur element deplasat în spate și număr alb central. Numerele cu trei cifre încap în aceeași dimensiune.
- Clusterul live afișează `n LIVE` deasupra și o pulsație circulară discretă; clusterul fără live rămâne static. Totalul rămâne `cluster.events.length`, conform logicii originale; liveCount este calculat din aceeași colecție.
- `LIVE NOW` apare lângă dată/oră în carusel, fără modificarea structurii sau gesturilor acestuia.
- Regula LIVE comună este început inclusiv / final exclusiv, pentru un eveniment public. Nu folosește o durată inventată sau doar un flag vechi din API. Se actualizează la limitele de timp și la revenirea în foreground. Home/Discover folosesc aceeași regulă.
- Reduce Motion păstrează marcajele și glowul static. În browser, animațiile se opresc în background și în afara viewportului. Animațiile native folosesc Reanimated, fără rerandarea întregii hărți la fiecare cadru.
- Punctul poziției utilizatorului rămâne componentă distinctă.

## Proprietarii implementării

- Geometrie, culoare și temporizare comune: `packages/app-core/src/maps/eventPin.ts`.
- Regula LIVE: `packages/app-core/src/events/live.ts`; consumatorii Home păstrează filtrele și ordinea existente.
- SVG, CSS și noduri DOM comune pentru Next/Expo Web/WebView: `packages/browser-core/src/maps/eventPin.ts`, `markers.ts` și `vectorMap.ts`.
- Native: `IosEventPin.tsx` (folosit și pe Android), `MapCluster.tsx`, `EventMapNative.tsx`.
- Expo Go: `EventMapExpoGo.tsx`, `webview/mapDocument.ts`, `webview/bridge.ts`. Intrările vechi `liveEventPin.ts` și `webview/iosEventPin.ts` reexportă implementarea comună.
- Sincronizare timp și descrieri: `EventsMapPanel.tsx`, `EventMap.web.tsx`, ambele adaptoare `VectorEventMap`, `EventsMapView.tsx` și traducerile `eventMap.clusterLive`.
- Carusel: `mapCarouselVisuals.tsx`, cele două `MapEventsCarousel` native și `features/events/map/MapEventsCarousel.tsx` / CSS din Next.
- Consistența indicatorilor Next: `useLiveEvent.ts`, `EventCard.tsx`, `EventBrowseCard.tsx`, `EventStatusBadge.tsx`, `EventMapSidebar.tsx`, `SelectedEventPopup.tsx`, `HomePreview.tsx`.

Checkoutul și modificările preexistente din navbar nu au fost modificate în această intervenție. Nu au fost schimbate contracte API, date partajate sau configurația API; nu s-au făcut commituri, push sau deployment.

## Verificări executate

Comenzile au folosit Node 24.18.0. Testele tsx și Chrome au fost rulate local în afara sandboxului Windows, care blochează `os.userInfo()`.

| Verificare | Comanda | Rezultat |
| --- | --- | --- |
| Logică comună | Din `packages/app-core`: `node --import tsx --test tests/*.test.ts` | 301 trecute, 0 eșuate, 0 omise |
| Native: hartă și gesturi | Din `apps/spottr-native`: `node --import tsx --test tests/map*.test.ts` | 30 trecute, 0 eșuate, 0 omise |
| Tipuri | TypeScript `--noEmit` pentru native, Next, app-core și browser-core, cu tsconfig-ul fiecăruia | Trecute |
| Arhitectură | `node tools/check-architecture.cjs` | OK |
| Export Expo Web | `sync-map-assets.cjs` și `expo export --platform web --output-dir dist` | Trecut |
| Flux complet Expo Web | `node apps/spottr-native/tests/browser-map.cjs` | Trecut cu logica originală restaurată |
| Flux complet Next | Aceeași comandă cu `MAP_TEST_URL=http://127.0.0.1:8084` | Trecut cu logica originală restaurată |
| Familia vizuală și stările live | `node apps/spottr-native/tests/browser-map-markers.cjs` | Trecut la 390×844: normal/live/selectat, ținta LIVE, ancoră fixă, cluster mixt/static/107 evenimente, zoom și desfacere originale, început/final live, Reduce Motion și pauză în background |
| Aura și pixeli | `node apps/spottr-native/tests/browser-ios-map-live-pin.cjs` | Trecut: lumină radială interioară, contur fix și mascat, vârf fix, suprafață tactilă, vizibilitate și clustere; pixel central roz `[255,0,80]` → `[255,84,119]` la propagare |
| Randarea finală a textelor | Fluxul map cu `MAP_DESIGN_ONLY=1`, în Expo Web și Next | Trecut în ambele: badge-ul și separatorul `LIVE NOW ·` |
| Diff și geometria originală | `git diff --check`; comparație directă cu versiunea anterioară a `geometry.ts` | OK |

Fluxurile complete Chrome verifică selecția pin/card, colapsarea și restaurarea caruselului, gesturi diagonale, anulare, apăsări rapide, zoom după gesturi, map/list, viewport desktop, Reduce Motion și rezultate goale/unice. API-ul de evenimente și geolocația sunt simulate; MapLibre și rendererul sunt reale. Aceste teste nu modifică date reale.

## Dovezi și limite

Capturi locale în `apps/spottr-native/artifacts/`:

- `map-live-family-mobile.png`
- `map-live-cluster-107.png`
- `map-live-current.png`, `next-map-live-current.png`
- `map-narrow-carousel.png`, `next-map-narrow-carousel.png`
- `map-desktop.png`, `next-map-desktop.png`

Unele capturi sunt făcute înaintea încărcării tile-urilor externe; ele verifică markerii și UI-ul. Stilul și sursele hărții de bază nu au fost schimbate.

Nu a fost disponibil un iPhone/Android conectat. Documentul WebView a fost verificat în Chromium, iar lifecycle-ul native prin fixture-uri; acestea nu echivalează cu Expo Go sau cu un build nativ instalat. Redarea SVG/blur, gesturile fizice și performanța pe dispozitiv iOS/Android rămân de verificat acolo. Nu se revendică validare Safari real sau 60/120 fps pe telefon.
