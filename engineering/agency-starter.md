# Bază de lucru pentru o agenție web și aplicații

Acesta este un schelet de instrucțiuni pentru proiecte asistate de agenți AI, independent de limbaj, framework, cloud și furnizor Git. Nu include o aplicație, un pipeline CI sau o configurație de deployment. Acestea se aleg pentru fiecare proiect.

## Cum îl folosești

1. Copiază acest director într-un repository nou al agenției. Pentru un proiect existent, îmbină fișierele cu regulile existente; nu suprascrie configurația clientului.
2. Completează `engineering/project-profile.md` după inspectarea proiectului și discutarea cerințelor clientului. Înlocuiește marcajele `TO_CONFIGURE` cu valori reale sau cu „Not applicable” și motivul. Comenzile trebuie verificate, nu presupuse.
3. Adaptează `AGENTS.md` la structura reală. Pentru un monorepo, folosește `templates/area-AGENTS.md` doar în zonele care au reguli distincte.
4. Alege regulile aplicabile din `engineering/invariants.md`. Nu introduce multi-tenancy, job-uri, compatibilitate între versiuni sau servicii suplimentare doar pentru că sunt descrise acolo.
5. Adaugă `.dev/` în fișierul `.gitignore` al proiectului dacă nu este deja ignorat. Planurile, handoff-urile și artefactele locale se păstrează acolo. Deciziile care trebuie păstrate de echipă se mută, fără secrete, în `engineering/`.
6. Configurează instrumentul AI pentru a descoperi skill-urile din `.agents/skills/`. Acest pachet nu configurează automat niciun instrument. Verifică într-o sesiune nouă că skill-urile sunt disponibile înainte să te bazezi pe selecția automată.
7. Rulează un task mic și verifică dacă agentul folosește comenzile, convențiile și limitele reale ale proiectului. Ajustează regulile pe baza problemelor observate.

## Unde pui informația

| Fișier | Rol |
| --- | --- |
| `AGENTS.md` | Regulile de lucru valabile în tot repository-ul |
| `engineering/project-profile.md` | Stack, directoare, comenzi, medii și reguli specifice clientului |
| `engineering/development.md` | Setup și lucru local |
| `engineering/invariants.md` | Proprietăți care trebuie păstrate în cod |
| `engineering/validation.md` | Ce verificări se aleg și cum se raportează |
| `engineering/review.md` | Criterii pentru review cu dovezi |
| `engineering/ui-verification.md` | Verificarea interacțiunilor și aspectului în browser |
| `.agents/skills/` | Cele cinci fluxuri de lucru reutilizabile |
| `templates/` | Plan, handoff, descriere PR/MR și reguli locale |

## Invocare

Dacă instrumentul suportă sintaxa cu `$`, poți folosi exemplele de mai jos. Altfel, cere explicit folosirea skill-ului după nume.

- `$agency-implement-feature Adaugă formularul de cerere ofertă conform criteriilor agreate.`
- `$agency-fix-bug Formularul trimite de două ori când apăs rapid butonul.`
- `$agency-review-change Verifică diff-ul față de ramura indicată, fără modificări.`
- `$agency-validate-ui Verifică formularul pe mobil, validarea și confirmarea trimiterii.`
- `$agency-finish-task Verifică ce este gata și pregătește predarea.`

## Cât proces aplici

Pentru un site simplu: profil scurt, comenzi reale de build și verificare, acceptanță vizuală, responsive, accesibilitate de bază și verificarea formularelor sau linkurilor schimbate. Nu este obligatoriu un backend sau un test E2E nou pentru fiecare modificare de text.

Pentru o aplicație cu autentificare și date: adaugă verificări ale permisiunilor, persistenței, erorilor și migrărilor unde sunt afectate. Pentru plăți sau webhooks, verifică și retry-urile, semnătura și efectele duplicate.

Pentru un SaaS sau o aplicație cu procese asincrone: documentează izolarea datelor, concurența, politica de retry și compatibilitatea versiunilor care rulează simultan.

## Ce s-a generalizat

S-au păstrat ideile: găsirea codului responsabil, acceptanță observabilă, teste care pot detecta defectul, review bazat pe dovezi și raportarea exactă a verificărilor.

Nu s-au transferat comenzile interne, integrațiile, căile aplicației, numele serviciilor, limitele infrastructurii, modelul de release sau rolurile speciale de agent. Acestea sunt configurate per proiect. Review-ul poate fi făcut direct; un agent separat este opțional dacă este disponibil și autorizat.

Acesta este un proces tehnic de execuție și predare. Contractele comerciale, ofertarea și politica juridică a agenției se stabilesc separat. Pachetul nu include o licență pentru materialele firmei sursă; înainte de distribuire publică sau comercializare, verifică drepturile de reutilizare aplicabile.
