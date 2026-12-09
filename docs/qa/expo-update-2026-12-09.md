# Actualizare Expo — 9 decembrie 2026

Expo a fost actualizat de la **58.0.23 la 58.1.2**, împreună cu cele 26 de pachete recomandate de verificarea SDK. Aplicația rămâne pe SDK 58, React Native 0.88.1 și React 19.3.0.

## Modificări

- `apps/spottr-native/package.json`: 27 de dependențe actualizate. Printre ele: `@expo/ui` 58.1.1, `expo-glass-effect` 58.0.6, `expo-image` 58.0.19, `expo-dev-client` 58.0.22 și `react-native-screens` 4.31.0. Lista completă este în diff-ul manifestului; versiunile instalate sunt salvate local în `.dev/expo-update-audit.json`.
- `pnpm-lock.yaml`: rezolvările noilor dependențe. Auditul comparat cu copia inițială confirmă că **singurul importer modificat este `apps/spottr-native`**. pnpm actualizase incidental dependențele TypeSpec declarate `latest`; importer-ul API și intrările necesare versiunilor lui inițiale au fost restaurate. Manifestul și contractele API nu sunt schimbate. Graful final a fost validat prin instalare frozen și verificările pnpm.
- `pnpm-workspace.yaml`: extensia pentru tipurile React din Screens urmărește acum seria `~4.31.0`. pnpm a adăugat excepții de vârstă pentru versiunile exacte selectate de actualizare, conform mecanismului deja folosit în repository. Nu s-au dezactivat politicile generale de verificare.

Patch-ul local pentru `@gorhom/bottom-sheet@5.2.14` este păstrat, cu același hash în lockfile. Codul patch-ului este prezent în variantele CommonJS și ESM instalate. React/types rămân izolate: native și Screens folosesc `@types/react` 19.3.0, iar Next folosește 19.2.18 cu React 19.2.8.

Nu s-au schimbat implementările aplicației în această intervenție. Modificările de checkout, hartă, LIVE, navbar și profil existente înaintea actualizării au fost păstrate.

## Fixture-uri de verificare actualizate

Prima rulare a suitei complete a găsit 8 eșecuri în fixture-urile existente. Corecțiile sunt exclusiv în teste și păstrează aserțiunile de comportament:

- `tests/native-layout.test.ts`: folosește tokenurile reale de temă și shade în locul unor mock-uri incomplete; verifică în continuare viewport-ul, tastatura, handoff-ul și apăsarea handle-ului.
- `tests/group-picker-lifecycle.test.ts`: izolează componentele secundare și stocarea promptului; testul continuă să execute logica reală de focus/unmount și confirmarea trimiterii.
- `tests/social.test.ts`: rezultatul așteptat include câmpul existent `friendRequestId: undefined`.
- `tests/browser-sheet.cjs`: folosește controalele actuale de cantitate și testID-ul CTA, în loc de radio buttons eliminate anterior. Fixture-ul Home furnizează orașul și header-ul din contractul actual. Alegerea unui bilet General/VIP se face prin apăsarea controalelor reale, cu verificarea cantităților și totalului, pentru mouse, touch și tastatură.

Nu au fost eliminate teste sau relaxate pragurile de verificare. Testul sintetic de inerție a ratat inițial pragul în rularea paralelă și a trecut separat, fără modificarea implementării ori a aserțiunii. Fluxul complet al sheeturilor a trecut după alinierea fixture-ului la UI-ul și contractul Home actuale.

## Verificări executate

Node **24.18.0**, pnpm **11.28.5**, Windows. Comenzile Expo și testele au folosit pachetele locale instalate. API-ul și plățile din verificările browser sunt simulate; nu s-au creat comenzi reale.

| Verificare | Comanda / context | Rezultat |
| --- | --- | --- |
| Compatibilitate Expo | Din native: `node node_modules/expo/bin/cli install --check` | Dependencies are up to date |
| Expo Doctor | Din native: `node node_modules/expo-doctor/bin/expo-doctor.js` | **20/20** |
| Instalare reproductibilă | `pnpm.cmd install --frozen-lockfile` | Trecut, politicile pnpm active |
| Audit scope/patch/types | `node .dev/expo-update-audit.cjs` | 27 pachete, doar importer native modificat, patch păstrat, tipuri React izolate |
| Tipuri native | Din native: `node node_modules/typescript/bin/tsc --noEmit` | Trecut |
| Tipuri Next | `node node_modules/typescript/bin/tsc --noEmit -p apps/pulse-app/tsconfig.json` | Trecut |
| Unit native | Din native: `node --import tsx --test --test-concurrency=2 tests/*.test.ts` | **903 trecute**, 0 eșuate, 0 omise |
| Unit app-core | Aceeași comandă din `packages/app-core` | **301 trecute**, 0 eșuate, 0 omise |
| Export platforme | Din native: `expo export --platform all --output-dir dist --max-workers 4`, după sincronizarea asset-urilor | Web, Android și iOS trecute; bundle-uri Hermes native generate |
| Arhitectură | `node tools/check-architecture.cjs` | OK, 817 fișiere |
| Surse module iOS | `node apps/spottr-native/scripts/verify-ios-native-sources.cjs` | Prezente |
| Hartă în Chrome | `node apps/spottr-native/tests/browser-map.cjs` | Trecut: clustere, carduri, gesturi, pin/select, anulare, map/list, desktop, user agent iPhone și Reduce Motion |
| Checkout în Chrome | `node apps/spottr-native/tests/browser-checkout.cjs` | Trecut: cantități, promo, billing, confirmare, erori/retry, callbackuri cold-start și plăți simulate |
| Sheeturi în Chrome | `node apps/spottr-native/tests/browser-sheet.cjs`; verificare separată `--clicks-only` | Trecute: scroll/handoff, inerție, anulare, deschidere întreruptă, drag din fotografie/text/organizator/stepper/footer în Explore și Home, mouse/touch/tastatură și checkout |
| Profil / bilete | `node .dev/profile-ticket-logo.cjs` | Trecut în Expo Web și Next: logo 93 px și trecerea la următorul card |
| Diff | `git diff --check` pe fișierele afectate | OK |

Logurile și auditul sunt locale în `.dev/expo-update-*.log` și `.dev/expo-update-audit.json`. Capturile browser sunt în `apps/spottr-native/artifacts/`.

`pnpm peers check` păstrează avertismentul existent din Next: `lucide-react@0.378.0` declară React până la 18, în timp ce aplicația web folosește React 19.2.8. Importer-ul Next, versiunea pictogramelor și React nu au fost modificate de actualizarea Expo. Expo Doctor nu raportează probleme pentru aplicația nativă.

Comanda Expo `install --fix --pnpm` a întâlnit un launcher pnpm cu quoting incorect pe Windows. Aceleași 26 de versiuni recomandate au fost instalate direct cu `pnpm.cmd`. Verificarea finală Expo și instalarea frozen au trecut. O încercare frozen offline a cerut metadate absente din cache; rularea normală cu verificările de supply chain active a trecut.

## Limite și reluare pe dispozitiv

Exporturile iOS/Android verifică bundle-urile JS/Hermes. Nu compilează și nu instalează aplicația Swift/Kotlin. Nu există un iPhone/Android conectat sau Xcode pe acest host, deci Liquid Glass, PaymentSheet și gesturile native pe dispozitiv nu au fost verificate fizic.

Development build-ul sau aplicația instalată trebuie reconstruite pentru noile module native. Sesiunea Metro existentă a utilizatorului trebuie repornită pentru a încărca noul toolchain; serverele utilizatorului de pe 8081/8082 nu au fost oprite sau repornite de agent. Următoarea verificare pe telefon: lansare, hartă/carduri/clustere și gesturi, profil/bilete/QR, sheeturi și un checkout în mediul de test.

Nu s-a făcut commit, push, deployment, build semnat sau modificare de date partajate.
