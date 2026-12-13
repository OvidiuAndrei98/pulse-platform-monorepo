# Stripe Connect · Accounts v2

Spottr folosește exclusiv **Accounts v2** pentru crearea și citirea conturilor, verificarea vânzărilor și **Account Links v2** pentru onboarding. Păstrăm identificatorii conturilor și referințele comenzilor. Nu există un comutator pentru revenirea la Accounts v1. Prefixul `/api/v1` din URL-urile Spottr aparține API-ului nostru.

## Condiții pentru vânzare

Folosim Direct Charges în RON, companii din România și Stripe-hosted onboarding. La crearea contului cerem `dashboard=express`, `defaults.responsibilities.fees_collector=application` și `losses_collector=stripe`. Verificăm și `requirements_collector=stripe`, calculat de Stripe. La citire solicităm explicit `identity`, `defaults`, `configuration.merchant`, `configuration.recipient` și `requirements`. Verificăm asocierea cu organizatorul, modul test/live, cerințele scadente și capabilitățile active pentru carduri, transferuri și viramente. Checkout-ul plătit recitește contul de la Stripe.

## Versiunea API

Stripe a introdus [Express cu tarife stabilite de platformă și Managed Risk](https://docs.stripe.com/changelog/endive/2026-11-18/express-accounts-v2-stripe-owned-pricing-negative-balance-liability) în `2026-11-18.endive`. Pentru crearea contului, API-ul Spottr trimite această versiune prin `stripe-go/v87 v87.2.0`. Versiunea implicită a contului din Workbench nu suprascrie antetul `Stripe-Version` trimis de SDK.

## Compatibilitate la upgrade

- [Account Links v2](https://docs.stripe.com/changelog/endive/2026-09-30/removes-configurations-parameter-from-v2-core-account-links-api) determină automat configurațiile pentru onboarding. Omiterea câmpului `configurations` este obligatorie pe Endive.
- Cererile noi pentru [Checkout Sessions](https://docs.stripe.com/changelog/endive/2026-09-30/remove-payment-method-types-checkout-sessions) și [PaymentIntents](https://docs.stripe.com/api/payment_intents/create) trimit `allowed_payment_method_types` cu valoarea `card`. Verificați în sandbox plățile găzduite și cele din aplicație, inclusiv promovările.
- Rezervările de promovare salvează versiunea API în datele cererii. Doar reluarea unei promovări vechi fără versiune păstrează antetul Dahlia, parametrul `payment_method_types` și cheia de idempotență inițială. O versiune necunoscută oprește retrimiterea. Evitați suprapunerea workerilor vechi cu cei noi.
- Verificați separat [versiunile destinațiilor webhook](https://docs.stripe.com/webhooks/versioning). Aliniați cele două destinații Snapshot la `2026-11-18.endive` în staging și verificați procesarea înainte de schimbarea din producție. Dacă înlocuiți o destinație, sincronizați și secretul ei de semnare. Notificările Thin nu au versiune de payload.

## Cele trei destinații din Stripe Workbench

Folosiți domeniul API al mediului respectiv. În staging este `https://api-staging.spottr.ro`. Alegeți **Your account** pentru notificările v2 despre conturile conectate, conform [ghidului de migrare](https://docs.stripe.com/connect/accounts-v2/migrate-integration). Fiecare destinație are propriul secret de semnare.

| Origine | Payload | Rută POST | Variabilă în API |
| --- | --- | --- | --- |
| Your account | Thin | `/api/v1/stripe/connect/v2/webhook` | `STRIPE_CONNECT_V2_WEBHOOK_SECRET` |
| Connected accounts | Snapshot | `/api/v1/stripe/connect/webhook` | `STRIPE_CONNECT_WEBHOOK_SECRET` |
| Your account | Snapshot | `/api/v1/stripe/webhook` | `STRIPE_WEBHOOK_SECRET` |

Selectați următoarele evenimente pe destinația **Thin**.

```text
v2.core.account.created
v2.core.account.updated
v2.core.account.closed
v2.core.account[configuration.merchant].updated
v2.core.account[configuration.merchant].capability_status_updated
v2.core.account[configuration.recipient].updated
v2.core.account[configuration.recipient].capability_status_updated
v2.core.account[defaults].updated
v2.core.account[identity].updated
v2.core.account[requirements].updated
v2.core.account[future_requirements].updated
```

Pe ambele destinații **Snapshot**, păstrați `checkout.session.completed`, `checkout.session.expired`, `payment_intent.succeeded`, `payment_intent.canceled`, `payment_intent.processing`, `payment_intent.requires_action`, `payment_intent.payment_failed`, `charge.refunded`, `refund.created`, `refund.updated` și `refund.failed`. În plus, pe **Connected accounts** păstrați `account.application.deauthorized` pentru revocarea accesului, iar pe **Your account** păstrați `application_fee.refunded` și `application_fee.refund.updated`. Eliminați abonamentul Snapshot `account.updated` la trecere. Noua versiune ignoră eventualele livrări rămase pentru acest tip.

Notificările Thin declanșează o citire actuală pentru contul deja asociat. Un eveniment duplicat sau întârziat nu poate aplica vechile valori. Un răspuns 200 poate indica și un cont neasociat ori un alt mediu. Confirmați efectul în Finance cu un cont de test asociat. La răspuns 400 verificați semnătura și formatul. La 503 verificați secretul dedicat, diferența dintre cele trei secrete și modul cheii API. La 500 verificați accesul Stripe și baza de date, apoi retrimiteți livrarea după remediere. Păstrați doar codurile de eroare și identificatorii tehnici necesari într-un loc protejat.

## Trecerea pe un mediu

1. În inventarul privat verificați conturile asociate, comenzile și tentativele de creare neconfirmate. Activați cele trei destinații în mediul corect și salvați separat secretul nou. Dacă destinația nouă a primit erori înainte de instalare, retrimiteți apoi evenimentele afectate.
2. În staging adăugați cheia `STRIPE_CONNECT_V2_WEBHOOK_SECRET` în JSON-ul existent `pulse-api/app-staging` din Secrets Manager. Păstrați celelalte valori. Pe branch-ul `staging`, cu modificările înregistrate în Git și directorul de lucru curat, la prima instalare cu această cheie folosiți `./infra/staging/Deploy-SpottrStagingApi.ps1 -StripeAccountsWebhookConfigured true` din rădăcina proiectului. Parametrul adaugă referința ECS către secret. La actualizările ulterioare scriptul păstrează valoarea omisă. În producție includeți separat referința la cheia din secretul mediului live în lista `secrets` a definiției taskului API. Scriptul de producție pornește de la definiția existentă.
3. Urmați [ordinea de instalare a versiunii Express](express-settlement.md). Opriți temporar inițierile de onboarding și plăți și evitați suprapunerea versiunilor API. Faceți backup și aplicați migrările până la `20261213040000_connect_accounts_version.sql` inclusiv înainte de pornire. Scriptul de staging rulează migrările. Verificați revizia activă și starea serviciului. În test și în live se aplică aceleași verificări de eligibilitate. Mediul cheii Stripe trebuie să corespundă contului și linkului de onboarding.
4. Folosiți un organizator de test aprobat, cu acordul curent acceptat. Verificați onboardingul, reînnoirea linkului și întoarcerea în web și în aplicație. Confirmați în contul citit prin v2 responsabilitățile, regiunea, moneda și stările capabilităților. Solicitați de două ori acces la [Express Dashboard](https://docs.stripe.com/api/accounts/login_link/create) și verificați că linkurile sunt noi. Acest serviciu Stripe este separat de Account Links pentru onboarding.
5. Simulați restricționarea și reactivarea unei capabilități, apoi retrimiteți o notificare mai veche. Verificați în Finance și la checkout. Confirmați prin comenzi și rambursări de test și cele două destinații Snapshot, inclusiv emiterea unică a biletelor și reconcilierea comisionului.
6. Pentru un cont Full asociat, verificați accesul la istoric și blocarea vânzărilor. Numai după confirmarea eligibilității și a accesului la comenzile existente folosiți deconectarea explicită pentru trecerea la un cont nou. Nu ștergeți conturile istorice din Stripe.

## Recuperare

Dacă apar probleme, opriți inițierile noi. Păstrați livrările și reconcilierea comenzilor existente. Corectați cu o versiune compatibilă și evitați rularea binarului anterior după migrare. Migrarea este intenționat ireversibilă.

Pentru aceeași generație de conectare, aplicația permite reluări pe același endpoint v2 cu aceeași cheie în primele 23 de ore. Este o limită internă conservatoare. [Idempotency în v2](https://docs.stripe.com/api-v2-overview#idempotency) depinde și de operația, mediul și contul folosit. O tentativă anterioară cu versiunea necunoscută (`NULL`) sau ieșită din fereastra internă produce 409. Verificați rezultatul în Stripe înainte de orice corecție manuală. Nu rotiți cheia și nu forțați o altă creare până când asocierea este clarificată.
