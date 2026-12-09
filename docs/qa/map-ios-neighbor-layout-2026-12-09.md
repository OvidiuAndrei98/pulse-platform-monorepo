# iOS: costul vecinilor în transformarea caruselului

## Observații și diagnostic

Utilizatorul a raportat în Expo Go, cu indicator FPS: zonele cu pini pot rămâne la 120 FPS, cele goale la 60 FPS; transformarea caruselului poate coborî la 40–50 FPS cu pini vizibili. Primul card este mai fluid decât un card din mijloc, care are vecini în ambele părți.

Aceste informații nu demonstrează un plafon permanent de 60 FPS al caruselului. Concluzia inițială că remedierea ar necesita obligatoriu un development build a fost prematură. Există separat o limitare raportată a clockului JS în RN 0.88.1, dar ea nu explică singură toate observațiile și nu a fost măsurată local pe telefon.

În Expo Go, harta este un WebView. Animațiile CSS ale pinilor LIVE și clusterelor rulează numai cât sunt în viewport; `IntersectionObserver` le oprește în afara ecranului. Prin urmare, activitatea de randare a scenei chiar diferă. Legătura exactă cu rata de refresh aleasă de iOS rămâne o ipoteză pentru măsurare fizică. Nu s-au modificat pinii și nu s-a adăugat o animație ascunsă pentru a ține ecranul activ.

Codul rendererului iOS arăta și muncă evitabilă: fiecare vecin își anima lățimea, înălțimea și raza, redimensiona masca fotografiei și aplica o scalare separată pe conținut. Vecinul păstrează însă același raport de aspect pe tot parcursul. Redimensionarea măștii și a subarborelui fotografiei nu este necesară pentru această scalare uniformă. În mijlocul caruselului există doi vecini vizibili, față de unul la capăt.

## Modificare

- `apps/spottr-native/src/map/MapEventsCarouselIOS.tsx`: vecinii au acum fotografie/mască cu dimensiuni fixe și o singură scalare pe shell, ancorată jos-centru. Cardul focal își păstrează transformarea de aspect existentă.
- `apps/spottr-native/src/map/mapCarouselVisuals.tsx`: stilul `castShadow` permite umbrei vecinului să fie desenată ca frate al fotografiei scalate. Umbra păstrează exact dimensiunile, raza, blurul de 14 px, offsetul de 4 px și opacitatea maximă de 28,8%; blurul nu este micșorat accidental de transformul fotografiei.
- `apps/spottr-native/tests/map-carousel-presentation.test.ts`: execută JSX-ul real iOS cu hook-uri și valori Animated controlate. Verifică layout static și echivalența conturului, crop-ului, poziției, peek-ului și umbrei.

Nu s-au schimbat fizica/timingul, driverul Animated, gesturile, selecția sau maparea pinilor. Izolarea caruselului iOS de Worklets este păstrată. Modificarea este JavaScript și poate fi verificată direct în Expo Go; nu are nevoie de rebuild nativ.

## Verificări executate

| Verificare | Rezultat |
| --- | --- |
| Regresia prezentării înaintea modificării | Eșec confirmat: dimensiunile shell-ului vecinului erau valori animate, nu layout static |
| Aceleași două teste după modificare | Trecut |
| Suitele `tests/map*.test.ts` | 32 teste trecute, 0 eșuate/omise, inclusiv cele două noi |
| Prezentare extinsă | 124 stări ale fixture-ului: primul/mijlocul/ultimul card, două dimensiuni, progres intermediar, overshoot și Reduce Motion on/off; toate trecute |
| TypeScript native | Trecut |
| Arhitectură | Trecut, 817 fișiere sursă |
| Export iOS/Hermes cu source map | Trecut; caruselul iOS optimizat este în bundle, rendererul Worklets al caruselului este exclus |
| `git diff --check` pe sursele modificate | Trecut |

Loguri: `.dev/map-neighbor-layout-{before,after,tests,final,types,ios-export}.log`. Baseline-ul surselor: `.dev/map-neighbor-layout-before/`. Exportul verificat: `.dev/map-neighbor-ios-export/`. Datele testelor sunt fictive; exportul nu este un build nativ instalat.

## Ce rămâne de confirmat

Feedback ulterior al utilizatorului pe telefon: optimizarea pare mai fluidă, cu aproximativ **90–100 FPS** în cazul care cobora anterior spre 40–50. Zonele fără pini rămân la aproximativ 60 și utilizatorul observă că aceasta afectează și animațiile. Acesta este un rezultat raportat de utilizator, nu un benchmark instrumentat al agentului. Optimizarea de layout a ajutat, însă problema cadenței în scena goală nu este rezolvată.

S-a demonstrat eliminarea layout-ului animat din măștile/fotografiile vecinilor și păstrarea geometriei. **Nu s-a măsurat pe acest host o creștere de FPS.** Nu este disponibil un iPhone controlabil, iar inspectorul Metro de pe 8081 a răspuns `[]`.

Utilizatorului i s-a cerut să repete după Fast Refresh/Reload cazul exact: card din mijloc cu ambii vecini și pini vizibili, apoi închidere/redeschidere, comparat cu primul card și cu o zonă fără pini. Dacă scăderea la 40–50 FPS persistă, următoarea investigație trebuie să măsoare separat update-urile animației și randarea UI, apoi costul materialului Liquid Glass și al umbrelor. Nu se declară rezolvarea completă a performanței fără această verificare fizică.
