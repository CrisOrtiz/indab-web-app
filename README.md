# INDAB web app

Web app for **INDAB Academy** and **Eleva Inversiones**.

- **INDAB Academy** teaches trading. The app has a public landing page, accounts (email/password
  and Google), an academy area for students and a repository of learning material that only
  enrolled students can open.
- **Eleva Inversiones** is INDAB's investment arm. It pools investor money, trades with it and
  pays investors a monthly return. The app has a public Eleva page and investor accounts
  (`investors/{uid}`) that only the investor and INDAB admins can read.

Built with Angular 22 (standalone components, signals, SCSS) and Firebase Authentication and
Cloud Firestore through the modular Firebase JS SDK (no AngularFire). The UI is in Latin American
Spanish (default), English and Brazilian Portuguese; see [Languages](#languages).

## Requirements

| Tool    | Version                                        | Why                                                                                                                      |
| ------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Node.js | `^24.15.0` (recommended), `^22.22.3` or `>=26` | Angular 22 CLI refuses older versions (e.g. Node 22.13 fails with an `EBADENGINE` / "unsupported Node.js version" error) |
| npm     | 11 (ships with Node 24)                        |                                                                                                                          |
| Java    | 21+                                            | Firebase emulators (Auth + Firestore)                                                                                    |
| Git     | any recent                                     |                                                                                                                          |

Check with `node -v`, `npm -v` and `java -version`. On Windows, install Node 24 LTS from
[nodejs.org](https://nodejs.org/) (or `nvm-windows`: `nvm install 24` then `nvm use 24`) and a JDK
such as [Eclipse Temurin 21](https://adoptium.net/). Open a new terminal afterwards so `PATH` updates.

The Angular CLI and Firebase CLI are dev dependencies, so there is nothing to install globally:
use `npx ng ...` and `npx firebase ...` (or the npm scripts below).

## Getting started

```bash
git clone https://github.com/CrisOrtiz/indab-web-app.git
cd indab-web-app
npm install
```

Run the emulators and the dev server in two terminals:

```bash
# terminal 1: Auth + Firestore emulators, Emulator UI at http://127.0.0.1:4000
npm run emulators

# terminal 2: dev server at http://localhost:4200 (same as `npx ng serve`)
npm start
```

The development environment (`src/environments/environment.development.ts`) points at the
emulators with the offline project `demo-indab`, so no real Firebase project or credentials are
needed to develop. Emulator data is thrown away when they stop. To keep it between runs:

```bash
npx firebase emulators:start --project demo-indab --only auth,firestore --import=.emulator-data --export-on-exit
```

(`.emulator-data/` is git-ignored.)

### Making yourself an admin or enrolled locally

1. Register at http://localhost:4200/register.
2. In the Emulator UI (http://127.0.0.1:4000/firestore), open `users/{your uid}` and set `role` to
   `admin`, or create `enrollments/{your uid}` with `academy: true` (boolean) and `courses: []`.
3. The app reacts immediately; `/academy/material` opens.

## Tests

```bash
npm test             # unit tests (Vitest through the Angular CLI), watch mode
npm run test:ci      # unit tests once, with a coverage report in coverage/
npm run test:rules   # Firestore security rules tests; starts the Firestore emulator itself (needs Java)
npm run test:functions # Cloud Functions unit tests (functions/src/**/*.spec.ts)
npm run test:e2e     # browser tests (Playwright); builds functions/, starts the emulators and ng serve (needs Java)
npm run test:all     # all of them, as CI runs them
```

| Suite      | Where                           | What it covers                                                                                                                                                                                                     |
| ---------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Unit       | `src/**/*.spec.ts`              | `AuthService`, guards, routes, login/register forms, admin page and service, header. Firebase is faked with `vi.mock`, no emulator needed.                                                                         |
| Rules      | `tests/firestore.rules.test.ts` | every collection in `firestore.rules`, allowed and denied, for visitor, student, enrolled, owner and admin                                                                                                         |
| End-to-end | `e2e/*.spec.ts`                 | the real app in Chromium against the Auth + Firestore emulators: register, login, guards, sign-out, admin grants access and promotes users, a practice replay is logged, reviewed and deleted (market data mocked) |

Before the first `npm run test:e2e`, install the browser once with `npx playwright install chromium`.
The e2e tests wipe the emulator data on every test, so stop `npm run emulators` before running them.
If a test fails, `npx playwright show-report` opens the report with screenshots and traces.

Every change to `firestore.rules` should come with a test in `tests/firestore.rules.test.ts`, and
every new page or user flow with a unit test and, for a main flow, an e2e test in `e2e/`.

## Firebase project and deploys

The real Firebase project is **`indab-academy`** (Firestore in `southamerica-west1`, Santiago;
Email/Password and Google sign-in enabled). Its web config is in `src/environments/environment.ts`.
Those values are public identifiers; access is enforced by the security rules.

```bash
npx firebase login          # once per machine
npm run deploy:rules        # deploy firestore.rules and firestore.indexes.json
npm run deploy              # production build + deploy to Firebase Hosting
```

`.firebaserc` makes `indab-academy` the default project, so no `--project` flag is needed.

### Hosting

The site is served from Firebase Hosting at **https://indab-academy.web.app** (also
`indab-academy.firebaseapp.com`, which `src/main.ts` sends to web.app before the app starts
(`core/seo/canonical-host.ts`): cTrader only knows the web.app return pages, and one host keeps one
sign-in and one installed app; Firebase's `/__/auth/` pages are not affected). `firebase.json` serves `dist/indab-web-app/browser`: the
prerendered public pages (`index.html`, `eleva/index.html`, ...; see [SEO](#seo-and-loading-speed))
as they are, and every other route through `index.csr.html` (so deep links like `/academy` work).
Hashed JS/CSS are cached for a year; HTML is always revalidated. Manual deploy from your machine:

```bash
npx firebase login   # once per machine, opens the browser
npm run deploy       # ng build + firebase deploy --only hosting
```

If the CLI reports that no Hosting site exists, open **Hosting** in the Firebase console, click
**Comenzar** once, and run `npm run deploy` again. Both hosting domains are in **Authentication >
Settings > Authorized domains** by default; add any custom domain there too, or Google sign-in fails on it.

### CI/CD (GitHub Actions)

`.github/workflows/ci.yml` runs on every push and pull request:

1. **Build and test**: `npm run build`, `npm run build:functions`, `npm run test:ci`,
   `npm run test:rules`, `npm run test:functions` and `npm run test:e2e` (Node 24, Java 21 for the
   emulators). They run in parallel jobs (unit tests; build + rules + functions tests; the e2e
   suite in two shards, `E2E_SHARD=1/2` and `2/2`, each with its own emulators), and the
   **Build and test** job passes only when all of them pass. Nothing deploys unless it passes.
   The coverage report and, on failure, the Playwright report of each shard are attached to the run.
2. **Deploy preview** (pull requests): a temporary preview URL posted as a PR comment. It is
   deleted when the PR is merged or closed (`.github/workflows/preview-cleanup.yml`) and expires
   after 1 day anyway. To delete every preview now: **Actions > Delete previews > Run workflow**.
3. **Deploy live site** (push to `main`): https://indab-academy.web.app, using the build that was tested.
4. **Deploy Firestore rules** (push to `main`, opt-in): `firestore.rules` and
   `firestore.indexes.json`, only when the repository variable `DEPLOY_FIRESTORE_RULES` is `true`.
5. **Deploy Cloud Functions** (push to `main`, opt-in): `functions/`, only when the repository
   variable `DEPLOY_FUNCTIONS` is `true`. See [Cloud Functions](#cloud-functions).

The deploy jobs need the repository secret `FIREBASE_SERVICE_ACCOUNT_INDAB_ACADEMY`; without it
they are skipped and only the tests run. To create the secret (and a service account with the
Hosting roles) run, from the repo folder:

```bash
npx firebase init hosting:github
```

Pick repository `CrisOrtiz/indab-web-app`; it uploads the secret to GitHub for you. Answer **No**
to the build-script and automatic-deploy questions, and don't commit the
`firebase-hosting-pull-request.yml` / `firebase-hosting-merge.yml` files it writes: delete them,
`ci.yml` already covers both.

To also deploy rules from CI:

1. In [Google Cloud IAM](https://console.cloud.google.com/iam-admin/iam?project=indab-academy), edit
   the `github-action-...@indab-academy.iam.gserviceaccount.com` account the command created and add
   the roles **Firebase Rules Admin**, **Cloud Datastore Index Admin** and **Service Usage Consumer**.
2. In GitHub, **Settings > Secrets and variables > Actions > Variables**, add
   `DEPLOY_FIRESTORE_RULES` = `true`.

Recommended: in **Settings > Branches**, protect `main` and require the **Build and test** check, so
a pull request with failing tests cannot be merged. Deploy jobs run in the `production`
environment, where you can add required reviewers if you want to approve each live deploy.

To run `ng serve` against the real project instead of the emulators, copy the config from
`environment.ts` into `environment.development.ts` and set `useEmulators: false` (do not commit that change).

Promote the first admin in the Firebase console: **Firestore Database** > `users/{uid}` of your
account > set `role` to `admin`.

The **superadmin** (`role: 'superadmin'`, Cris's own account since 2026-12-09) has every admin power
plus its own panel at `/superadmin` (see [Superadmin panel](#superadmin-panel)). It is set the same way, by hand in the
console; the rules let no one (admins, the superadmin itself) give, change or take that role from
the app. Code checks admin powers with `isAdminRole()` / `AuthService.isAdmin()` (both include the
superadmin) and superadmin-only views with `AuthService.isSuperAdmin()` / rules `isSuperAdmin()`.

Never commit service account keys (`*-firebase-adminsdk-*.json`, `service-account*.json`) or
`.env` files; they are git-ignored. For CI or automated deploys, pass the key through an
environment variable / secret and point `GOOGLE_APPLICATION_CREDENTIALS` at a temporary file.
The service account needs the _Firebase Admin_ and _Service Usage Consumer_ roles for `firebase deploy`.

## Access model

| Collection                                                                 | Who can read                                                                                                                                           | Who can write                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users/{uid}`                                                              | owner, trainers, admins                                                                                                                                | owner creates as `student` and edits `displayName`, `photoURL` (an inline JPEG/PNG/WebP `data:` URL up to 100,000 characters), `birthDate` (`YYYY-MM-DD`) and `whatsapp` (`+` and 8-15 digits, optional), and sets `legal` (`{version, acceptedAt}` at server time: the legal texts they accepted); admins change `role` to `student`, `trainer` or `admin` and a student's `mentorshipIds` (not their own); trainers change only a student's `mentorshipIds`                                                                                                                                                                    |
| `users/{uid}/sessions/{id}` (browsers signed in)                           | owner                                                                                                                                                  | each browser creates its own entry and refreshes `lastSeen`; the owner signs one out by setting `revoked` (once) and deletes entries; admins delete                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `enrollments/{uid}` `{academy, courses[], funding?, updatedAt, updatedBy}` | owner, trainers, admins                                                                                                                                | admins; trainers only turn `academy` on for a student (signed, server time, courses kept), never off                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `courses/{id}`                                                             | everyone if `published`, admins                                                                                                                        | admins                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `courses/{id}/lessons/{id}`                                                | users enrolled in that course or with academy access                                                                                                   | admins                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `materials/{id}`                                                           | trainers and admins with academy access; students with academy access read the published ones for everyone or assigned to them (by name or mentorship) | trainers and admins (links only: title, description, kind, https url, topic, audience, published)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `investors/{uid}` (Eleva)                                                  | owner, admins                                                                                                                                          | admins                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `mentorships/{id}` (group of students and their mentors)                   | trainers, admins; students read the ones in their `users/{uid}.mentorshipIds`                                                                          | admins (shape validated: name, mentors, start/end `YYYY-MM-DD`, `active`); deleting one also takes it off its students                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `evaluations/{id}` (timed practice evaluation)                             | trainers, admins, assigned students (in `studentIds` or in one of its `mentorshipIds`)                                                                 | trainers and admins (shape validated)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `practiceSessions/{id}` (chart replay)                                     | owner, trainers, admins; attempts at evaluations with published results also to everyone with academy access, for the ranking                          | owner with academy access creates it and updates its summary and `resume` (where the replay is) until `finished`; an evaluation attempt has the id `{evaluationId}_{uid}` (one per student), must start inside the window on the evaluation's settings, and is locked 2 minutes after its time limit plus any `extraMinutes` trainers add (after that it can only be closed: orders cancelled, positions closed as the session ends, marked finished); admins delete, trainers delete evaluation attempts to restart them; the owner deletes active free practice with `tradeCount` 0 (ending it without an entry keeps nothing) |
| `practiceSessions/{id}/trades/{id}`                                        | session owner, trainers, admins                                                                                                                        | session owner opens trades while the session is active (and, in an evaluation, before the time is up) and closes each once (entry never editable); admins delete, trainers delete an evaluation attempt's trades, the owner the never-filled orders of free practice it discards                                                                                                                                                                                                                                                                                                                                                 |
| `evaluations/{id}/adjustments/{id}` (extra time, restarts)                 | trainers, admins                                                                                                                                       | trainers and admins record each one with a reason; never edited or deleted                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `evaluations/{id}/rubrics/{uid}` (mentor rubric)                           | trainers, admins; the student it rates once results are published                                                                                      | trainers and admins (five criteria, 1 to 5)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `evaluations/{id}/grades/{uid}` (INDAB score)                              | trainers, admins; assigned students once results are published                                                                                         | trainers and admins (saved from the results page; 0 to 100)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `examForms/{id}` (evaluation form, no answers)                             | trainers, admins; published forms to their assigned students (`audience` `all`, in `studentIds` or in `mentorshipIds`)                                 | trainers and admins (shape validated); trainers and admins delete                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `examKeys/{examId}` (right answers)                                        | trainers, admins; students once results with answers are published                                                                                     | trainers and admins                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `examSubmissions/{examId}_{uid}_{n}` (attempt)                             | owner, trainers, admins                                                                                                                                | owner with academy access starts attempt `n` (up to `maxAttempts`, inside the window, after the previous one is handed in) and saves answers until handing in or 2 minutes after its deadline                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `examGrades/{submissionId}`                                                | trainers, admins; the student once results are published                                                                                               | trainers and admins, for an existing attempt                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `mentorNotes/{id}` (a mentor's note)                                       | trainers, admins; the student it is about                                                                                                              | admins on any student's work; trainers and admins who mentor one of the student's mentorships (named in `mentorshipId`); on the student's own practice session, evaluation attempt or form attempt; the author edits, the author or an admin deletes                                                                                                                                                                                                                                                                                                                                                                             |
| `users/{uid}/notifications/{id}` (the bell)                                | owner                                                                                                                                                  | the sender, once per event (the id names it): a note's author in the same batch as the note; staff for an evaluation or form given to the student or its published results; a student for their own finished practice, evaluation or handed-in form, to staff who follow them for it; the owner marks read and deletes                                                                                                                                                                                                                                                                                                           |
| `users/{uid}/settings/notifications`                                       | owner                                                                                                                                                  | trainers and admins, their own (what they follow and which activity they hear of)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `users/{uid}/settings/chart`                                               | owner                                                                                                                                                  | everyone, their own (the practice chart's indicators and their setups, known ids only)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `marketNews/{id}` (a release)                                              | academy access                                                                                                                                         | trainers, admins                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `reviews/{uid}`                                                            | author, admins; everyone once `featured`                                                                                                               | the author with academy access (stars 1-5, 20-600 characters, name, optional photo; any edit unpicks it); admins only set `featured`; author or admin deletes                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `users/{uid}/fundingAccounts/{id}` (Fondeos)                               | owner, admins; trainers if `visibleToMentors` (also as a collection group)                                                                             | the owner while they have the tool (`enrollments/{uid}.funding`, admins always): size, monthly goal, limits, status and a `days` map of closing balances (shape checked); owner or admin deletes                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `follows/{kind}/subjects/{id}/followers/{uid}`                             | that trainer or admin; students, the lists of what concerns them (themselves, their mentorships, their evaluations and forms, `all`)                   | that trainer or admin (`types`: `practiceFinished`, `evaluationFinished`, `examSubmitted`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `config/features` (feature flags)                                          | every signed-in account                                                                                                                                | the superadmin (`flags` map of `on` / `staff` / `admins` / `superadmin`, `testers` uids per feature, signed, server time)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `appErrors/{id}` (error log)                                               | the superadmin                                                                                                                                         | each signed-in person creates entries about themselves (`app` or `server`, bounded texts, server time); the superadmin deletes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

A user gets access to the academy and the material repository when an admin or a trainer
(mentor) turns on "Acceso a la academia" for them in `/admin/users` (the "Usuarios" card in
`/admin`, "Estudiantes" for trainers, which writes `enrollments/{uid}` with `academy: true`).
Trainers there see only students: they open the academy to new accounts and put students in
mentorships, but cannot change roles or take access away. Admins also promote or demote other
users there. The first admin has to be set by hand: in the Firebase console, open `users/{uid}` for
that account and change `role` to `admin`. Admins cannot remove their own admin role, so there is always at least one.
Trainers (role `trainer`, appointed by an admin) have academy access, set up practice evaluations
and evaluation forms, grade them and review practice, but cannot change roles, academy access or
mentorships, or delete practice sessions. The route guards mirror these checks in the UI, but
the rules are what actually protect the data. Anything not listed is denied.

Academy content (material, lessons, practice, ranking) also needs a confirmed email
(`request.auth.token.email_verified`): Google accounts have it, and email sign-ups confirm the
link sent at registration. Until then, while an account has no `birthDate` (Google and older
accounts), and until the user accepts the current legal texts (see "Legal texts"), every guarded
page sends the user to `/account-setup`.

Open sessions (`/profile`) are tracked in Firestore because the client SDK cannot list or revoke
another browser's sign-in. Signing a session out flags it, and that browser signs itself out as
soon as it is online; true token revocation needs the Admin SDK (a Cloud Function, Blaze plan).
Changing the password does revoke every other session, since Firebase ends them on that change.

## Routes

| Path                             | Access                                                                                                                                                                                           |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/` landing, `/eleva`            | public                                                                                                                                                                                           |
| `/legal`                         | public (risk notice, terms of use and privacy note; linked from the footer)                                                                                                                      |
| `/login`, `/register`            | signed-out visitors                                                                                                                                                                              |
| `/account-setup`                 | signed-in users who still have to confirm their email, give their birth date or accept the legal texts (the other guards send them here)                                                         |
| `/academy`                       | signed-in users (shows "pending" until enrolled)                                                                                                                                                 |
| `/profile`                       | signed-in users (photo, name, birth date, WhatsApp, password, open sessions, language, practice P/L, review of INDAB; opened from the avatar menu)                                               |
| `/academy/material`              | enrolled users (study material by topic: videos, presentations, documents, links; `/academy/material/:id` plays or shows one; `/repository` redirects)                                           |
| `/academy/practice`              | enrolled users (chart-replay trading practice: free practice and assigned evaluations)                                                                                                           |
| `/academy/practice/sessions/:id` | enrolled users and staff (one practice session or evaluation attempt with its review and mentor notes; notifications link here)                                                                  |
| `/academy/ranking`               | enrolled users (rankings of published evaluations)                                                                                                                                               |
| `/academy/funding`               | users an admin turned Fondeos on for, admins and trainers (funded accounts with the monthly goal, opened from `/tools`; staff also see shared accounts; `/academy/funding/:owner/:id` opens one) |
| `/tools`                         | public ("Herramientas" in the header: cards for Fondeos, only to who may open it, and the calendar)                                                                                              |
| `/tools/bot`                     | whoever the `bot` flag lets in (default "Solo superadmin" + testers; "INDAB Bot": copies a master cTrader account's trades to the person's other own accounts; card on `/tools`)                 |
| `/calendar`                      | public (live economic calendar, TradingView's free widget; opened from `/tools`, prerendered)                                                                                                    |
| `/academy/calendar`              | redirects to `/calendar` (the calendar moved from the academy to `/tools`)                                                                                                                       |
| `/academy/exams`                 | enrolled users (assigned evaluation forms: answer, see grades; `/academy/exams/:id` takes one)                                                                                                   |
| `/superadmin`                    | the superadmin (server check, links to `/superadmin/features`, `/superadmin/errors`, `/superadmin/trade-log` and Google Cloud's server logs; `/admin/trade-log` redirects)                       |
| `/admin`                         | trainers and admins (a card per tool; trainers do not get the users card)                                                                                                                        |
| `/admin/mentor`                  | trainers and admins (mentor dashboard: practice, averages and pending work of each mentorship they lead; admins see all)                                                                         |
| `/admin/users`                   | admins (users, roles, academy access and each student's mentorships); trainers (students only: grant access, mentorships)                                                                        |
| `/admin/reviews`                 | admins (students' reviews from `/profile`: pick which ones the landing shows, or delete them)                                                                                                    |
| `/admin/mentorships`             | trainers and admins (admins create, edit, pause and delete mentorships; trainers see them and their students)                                                                                    |
| `/admin/material`                | trainers and admins (add study material by link, preview it, choose who sees it, publish, hide or delete it)                                                                                     |
| `/admin/practice`                | trainers and admins (review students' practice sessions on the chart; admins delete them)                                                                                                        |
| `/admin/evaluations`             | trainers and admins (set up timed evaluations, see and publish their results)                                                                                                                    |
| `/admin/news`                    | trainers and admins (INDAB's economic news calendar shown on the practice chart; loads the official US dates)                                                                                    |
| `/admin/forms`                   | trainers and admins (build scored evaluation forms; `/admin/forms/:id` grades submissions and publishes results)                                                                                 |

## Legal texts

Cris, 2026-12-15. `/legal` shows INDAB's risk notice (CFD/leverage losses, nothing is financial
advice, the AI can be wrong, each order is the user's), short terms of use (with an intellectual
property clause: the app, its code, design and own indicators belong to Cristhian Edwin Ortiz
Mercado, offered as a social contribution to the INDAB Academy community) and a privacy note
(what is stored, who sees it, what goes to Google, cTrader and the AI providers). The texts live
in `src/app/features/legal/legal-texts.ts` in the three languages, outside `messages` so they
stay out of the first download; `<app-legal-docs>` shows them, folded on the setup step.

Every signed-in user accepts them on `/account-setup` (a box, then "Aceptar y continuar"), which
saves `users/{uid}.legal = {version, acceptedAt}`; the rules only let the user write it, with the
server's time. `AuthService.setupStep()` asks again whenever `LEGAL_VERSION`
(`src/app/core/legal/legal.ts`) differs from the saved version, so:

- Any change to a text sets a new `LEGAL_VERSION` (the date of the change) and the `updated` line
  in all three languages; everyone accepts again the next time they open a page.
- The privacy note describes what the code stores and sends: when a feature starts storing or
  sending something new (another collection with personal data, another AI provider), update it.
- cTrader's Open API terms ask that each trader authorizes the app with their own cTrader ID and
  explicit consent; the terms tell users to connect only their own accounts.

These texts were written for the app as it is, not by a lawyer; have one review them before
relying on them, above all for Eleva and for real-money trading.

## Languages

The site speaks Spanish (Latin America, `es-419`, the default), English (`en-US`) and Brazilian
Portuguese (`pt-BR`). Visitors pick the language from the flag menu in the header (Mexico, USA,
Brazil); the choice is saved in the browser (`localStorage`, key `indab.language`) and the page
switches without reloading.

Translation happens at runtime, not with Angular's build-time `@angular/localize`: that would build
one copy of the site per language under `/es/`, `/en/`, `/pt/` and need a full reload to switch,
which complicates the single Firebase Hosting site and its rewrites. No i18n library is used either
(same reason as skipping AngularFire: they lag Angular releases).

- `src/app/core/i18n/messages/es.ts` holds every text and defines the `Messages` type;
  `en.ts` and `pt.ts` must have exactly the same keys, so a missing translation fails the build.
  Texts with values are functions, e.g. `count: (shown, total) => ...`.
- `I18n` (`i18n.service.ts`): `messages()` and `language()` signals and `use(language)`. Spanish
  is bundled; English and Portuguese are lazy chunks loaded the first time they are picked.
- Templates read `i18n.messages()` (often through `@let t = i18n.messages().section;`).
- Route `title`s are keys of `messages.titles`, translated by `I18nTitleStrategy`.
- Dates use the `localDate` pipe, which follows the language. Numbers and prices keep the
  `1,250.00` format traders expect in every language.
- `<html lang>` and Firebase Auth emails (password reset) follow the language too.
- A `?lang=en` (or `es`, `pt`) link opens the site in that language without saving it; search
  engines use these links (see [SEO](#seo-and-loading-speed)).
- Content stored in Firestore (course and material titles, students' names) is not translated.

To add a text: add it to `es.ts`, then to `en.ts` and `pt.ts` (the build tells you if one is
missing). To add a language: a new file in `messages/`, an entry in `LANGUAGES` and `loaders` in
`i18n.service.ts`, and its Angular locale data in `local-date.pipe.ts`.

## Light and dark mode

Signed-in users pick **Sistema / Claro / Oscuro** in the account menu (their photo in the
header). Visitors and anyone on "Sistema" follow the device's setting, live. The choice is
saved in the browser (`localStorage` key `indab.theme`), not in Firestore.

- `ThemeService` (`src/app/core/theme`) sets `data-theme="light|dark"` on `<html>`;
  `src/styles.scss` redefines the color tokens for dark. Use the tokens, never fixed colors.
- A small script in `src/index.html` sets the attribute before the page paints, so prerendered
  pages do not flash white.
- The practice chart re-reads the tokens when the theme changes; the logo is inverted.

## SEO and loading speed

- **Prerendering**: `ng build` renders the public pages (`/`, `/eleva`, `/calendar`, `/login`, `/register`,
  listed in `src/app/app.routes.server.ts`) to static HTML in Spanish (`outputMode: "static"`,
  `@angular/ssr`, no server needed, so it works on the free Spark plan). Search engines and link
  previews (WhatsApp, Facebook, LinkedIn) read their text and tags without running JavaScript.
  The browser then starts the app over that HTML (no hydration, because the visitor's language
  may differ). Code that touches `window`, `localStorage` or `IntersectionObserver` must cope
  with running at build time (`isPlatformBrowser`, or try/catch like `I18n`).
- **Meta tags**: `Seo` (`src/app/core/seo/seo.service.ts`) sets the description, robots,
  canonical link, `hreflang` alternates and Open Graph / Twitter tags for each route and language.
  Public routes carry `data: { description: '<key>' } satisfies SeoData` (texts in
  `messages.seo.descriptions`); every other route is `noindex`. Share image: `public/og-image.png`.
- **Language links**: `?lang=es|en|pt` opens the site in that language for the visit (not saved);
  search engines get those links as the English and Portuguese versions of each public page.
- **Crawler files**: `public/robots.txt` (keeps crawlers out of the signed-in areas) and
  `public/sitemap.xml` (public pages in the three languages). The JSON-LD organization data is in
  `src/index.html`. Add a new public page to `app.routes.server.ts` and the sitemap.
- **Lazy loading**: every page is a lazy route; the chart library, English/Portuguese texts and
  `@angular/forms` load only where used. The Firestore SDK (about 470 kB of the old 918 kB
  first download) loads only once someone signs in or opens login/register: `FIRESTORE_LOADER`
  loads it, and `AuthService` awaits it before the guards let a signed-in user in, so the
  services of signed-in pages can still `inject(FIRESTORE)`. A public page that needs Firestore
  must `await inject(FIRESTORE_LOADER).load()` instead. The landing does so only once a visitor
  scrolls near its testimonials (`FEATURED_REVIEWS`), to read the reviews admins picked.

## Installable app (PWA)

- **Manifest**: `public/manifest.webmanifest` (`display: standalone`, icons cut from the logo's
  mark, a maskable one for Android). iOS reads the `apple-touch-icon` and the
  `apple-mobile-web-app-*` tags in `src/index.html`.
- **Service worker**: production builds only (`serviceWorker` in `angular.json`,
  `provideServiceWorker` in `app.config.ts`, registered once the app is stable).
  `ngsw-config.json` caches the app's own files: the JS/CSS and `index.csr.html` up front (the
  app shell for every page, also offline), images on first use. Firestore, Auth, Binance candles
  and the TradingView widget are other origins and always go to the network; nothing is cached as
  data. Navigation never captures `/__/*` (Firebase's reserved URLs).
- **Updates**: `AppUpdates` (`core/pwa`) checks for a new deploy when the app comes back to the
  screen and every 30 minutes; once it is downloaded, a banner (`shared/pwa/update-banner`) offers
  to reload. Hosting serves `ngsw-worker.js`, `ngsw.json` and the manifest with `no-cache`, and
  only hashed bundles (`name-XXXXXXXX.js|css`) as immutable (`firebase.json`).
- **Install option**: `AppInstall` keeps the install prompt of Chrome/Edge (Android, Windows, Mac;
  an early listener in `index.html` catches it before the app starts). iPhone/iPad and Safari on a
  Mac have no prompt, so the option opens instructions (`shared/pwa/install-help`): Share > Add to
  Home Screen, or File > Add to Dock. Where it shows: with the side drawer (up to 1080 px) as
  "Usar INDAB como app" at the drawer's bottom (Cris, 2026-12-10); without it (iPad and tablets
  in landscape, Windows, Mac) as "Instalar app" in the account menu, and never in both (Cris,
  2026-12-15). Inside the installed app the option is hidden. The footer's "Instalar app" is
  **switched off** (Cris, 2026-10-27): `INSTALL_OFFER_ENABLED` is `false`.
- **Reopening where it was left** (Cris, 2026-12-17): `LastPlaceService` (`core/pwa/last-place.ts`)
  keeps, only inside the installed app (any `display-mode` but `browser`, or iOS's
  `navigator.standalone`), the last page reached and whose account it was, in localStorage
  (`indab.lastPlace`). When the app opens on its `start_url` ("/" with nothing after it),
  `resumeGuard` on the home route sends it back there, if the same account (or nobody) is signed
  in; the page's own guards still decide. Links that open the app on a page of their own
  (notifications, shared links) and browser tabs are left alone. Sign-in, register, account setup,
  legal, cTrader's return pages and not found are never reopened; signing out, a page that no
  longer opens or a session that takes over 5 s to come back start the app on the home page.
- **Testing it**: `ng serve` has no service worker. Run `npm run build` and serve
  `dist/indab-web-app/browser` with `npx firebase emulators:start --only hosting`, then open
  http://localhost:5000 (Chrome DevTools > Application shows the manifest and worker).
- Push notifications are not set up (they need a server to send them).

## Protecting the study material

The material lives where staff upload it (YouTube, Vimeo, Google Drive, Slides, Docs, Canva),
so who can open the file at all is set there. The app adds what a web page can:

- Firestore rules: only users with academy access (confirmed email) read `materials`, and
  students only the published ones meant for them.
- The player's iframe is sandboxed without pop-ups or top navigation, so "Watch on YouTube",
  Drive's pop-out and similar buttons do nothing. Its fullscreen is off; the page's own
  "Pantalla completa" button enlarges the frame (or fills the window on iPhone), so the
  watermark stays on.
- A faint watermark with the viewer's name and email moves over the player every 20 s, so a
  screen recording or photo says who leaked it.
- Students get no link to the original file (staff do) and right-click on the player is off.
- `/admin/material` tells staff how to share each site. The strongest free option is Google
  Drive / Slides / Docs shared as **Restricted** with a Google group of the students, with
  "Viewers can download, print and copy" turned off: a copied link then works for nobody else.
  YouTube cannot limit a video to one site (an unlisted link works anywhere); Vimeo can, on a
  paid plan.

Limits: anyone who can watch can screen-record or film the screen, and anyone with DevTools can
read the frame's address; only restricted sharing at the source (or a paid video host with
signed URLs) makes that address useless to others.

## Trading practice (chart replay and live)

`/academy/practice` replays real historical candles bar by bar. For now the only market is
gold, through Binance Futures' XAUUSDT perpetual (listed January 2026), which follows spot
XAU/USD closely. Candles come from Binance's public futures market-data API
(`fapi.binance.com/fapi/v1/klines`): free, no API key, fetched by each student's browser. Like
TradingView's XAU/USD, the chart leaves out the hours spot gold is closed (Friday 17:00 to Sunday
18:00 New York time and the daily 17:00-18:00 break, `market-hours.ts`) and minutes with no
trades; replays never start while it is closed. Older sessions on PAXG/USDT (the gold token used
before, thin and traded on weekends) still load from the spot API for review. USD/JPY and NASDAQ
are planned but need a data source licensed for showing prices to students (Dukascopy's free
feed is for personal use only, and free APIs don't allow display to third parties).

Each session starts at a random moment or on a date the student picks (on a 4-hour boundary, at
least 30 days before today), with the dates optionally hidden. The replay runs on one-minute candles, fetched 1000 at a time
as it goes, and the chart builds them into bars of the timeframe the student picks: 1m, 3m, 5m,
15m (the default), 1h or 4h, switchable at any time; each timeframe shows its 1000 bars of
history before the start. Every bar is the open of its first minute, the highest high, lowest
low and close of its last, so the timeframes agree (a 3m bar is three 1m bars, a 1h bar four 15m
bars, the bar in the making included); a test in `practice.spec.ts` checks this across all six.
"Siguiente vela" shows the next bar of that timeframe, and orders, stops and the stop out are
checked minute by minute.

Students start with 200 virtual USD and trade in lots (1 lot = 100 oz) with 1:200 leverage: a
position ties up 0.5% of its value as margin (about 20 USD per 0.01 lots with gold near 4,000), and every position is closed (stop out) when equity
falls below 50% of the margin in use. Orders are market, limit or stop, with optional stop loss
and take profit. The screen follows TradingView: one-click Buy/Sell over the chart, an order
panel with Market/Limit/Stop tabs, lots with their margin, and take profit / stop loss switches
that show their P/L and the reward to risk, plus an account summary and Positions / Orders /
History tabs under the chart. Every order, position, stop loss and take profit is a line on the
chart with a label showing its size and P/L and a × to close, cancel or remove it; order prices
and stops can be dragged by the line or the label. Students can hold several positions and
pending orders at once, as far as the margin goes: labels that would cover each other are
stacked below their lines with a dashed leader, and a chip under the one-click box counts the
live positions and orders (a tap opens their list). A refused one-click order says why right
under the box, with the lots the free margin still covers. As in TradingView, nothing is on the chart
until the student adds an order: the "+" next to the price scale (under the pointer, or where a
finger taps on a phone) offers a buy or sell limit/stop at that price, "add order" or a
horizontal line. The order then shows as a line with its Buy/Sell button (off, with a "!" saying
why, while it cannot be placed), its lots (a quantity pad), its order type (a Market/Limit/Stop
menu), TP and SL tabs to drag out (or click for a default distance) with the profit or loss band
shaded, and a × to discard it. Dragging a TP/SL back onto its entry removes it; dragging up or
down from an open position pulls out a new one. Working on the order panel shows its order on
the chart too. Once placed, an order or position line no longer names its side: its size is
filled blue for a buy and red for a sell, as in TradingView. The bar on top of the chart has the
timeframes and two menus: indicators (EMA 20, 50, 100 and 200, volume, RSI 14 in its own pane with
its SMA 14, dotted 70/60/50/40/30 levels, overbought/oversold shading above 70 and below 30, and
TradingView's own regular Bull/Bear divergences, and with TradingView's defaults Bollinger Bands,
MACD and stochastic and ATR in panes of their own, the ADX with its +DI/-DI and a dotted 25,
SuperTrend with BUY/SELL labels and the daily
VWAP, and INDAB's own ICT tools: session killzones in New York hours, daily pivot points, fair
value gaps, market structure with BOS/CHoCH, previous day/week/month highs and lows, order
blocks, liquidity (equal highs/lows and sweeps) and the last leg's premium/discount with its 50%
and OTE (62%-79%), plus an SMC structures and FVG tool like TradingView's (BOS/CHoCH from the
protected level, the current structure with five Fibonacci levels, open FVGs that turn grey when
mitigated, with TradingView's defaults and solid/dashed/dotted line styles); all computed only from the bars shown, each named on the chart (at the end of
its line, at its pane's top left, or in the words of its boxes and levels) and set up from the gear next to it in a dialog
like TradingView's: inputs, line colors and widths, whether its name shows, and the timeframes it shows on) and drawings
in TradingView's sections (trend line, ray, extended line, arrow, horizontal
line and ray, vertical line, parallel channel, rectangle, Fibonacci retracement, Gann box, Elliott impulse
and correction waves, long and short positions with target, stop and risk/reward, price range,
and fixed range volume profile). The RSI alone is on until a user picks their own indicators,
which are kept with their setups in `users/{uid}/settings/chart` for their next sessions. Indicators and
drawing tools open in TradingView-style windows with a search, categories and a star per item; starred
indicators show under Favoritos in their window and the first 5 starred drawing tools in a bar on the chart
that can be dragged by its grip, folded or turned off from the drawings window (place kept per device in
localStorage `indab.chartFavBar`); stars are kept as `favoriteIndicators` / `favoriteTools` in the same
document. Drawings work as in TradingView's app: click each point; on a touch screen a crosshair cursor
appears as soon as a tool is picked, a drag anywhere moves it by the same amount (the finger never hides
the point) and a tap sets the point there, under a banner with the step ("1 de 2") and a bin that cancels; tap a
drawing to select it, drag its handles or body to adjust it, and recolor or delete it from its bar. A Statistics tab, the end screen and the admin
review show the session's win rate, profit factor, average win and loss, maximum drawdown and
equity curve.

### Live trading

Free practice can also run **live** ("En vivo", Cris 2026-11-11): instead of a replay, the chart
shows today's bars up to now and then follows the market minute by minute through Binance's
public futures WebSocket (`wss://fstream.binance.com/market/ws/xauusdt@kline_1m`, free, no key,
opened by each student's browser; Binance moved kline streams under `/market` in 2026). The
forming candle updates a few times a second; orders fill and stops trigger on the price path
between updates, never on prices from before an order was placed. There is no play, step or
speed, dates are shown, and live sessions cannot start while gold is closed. The stream
reconnects by itself (and before Binance's 24-hour cut) and fetches the minutes it missed.
Like a broker, positions and orders keep running while the student is away: on coming back
(a reload, another device, or closing it from the list) the page loads the minutes since and
settles what filled or hit a stop meanwhile. Sessions are marked `live: true`; the rules only
accept it on free practice starting within a few minutes of now. Where a live session is goes to
Firestore only when the page goes away or something other than the minute changes, so a session
left open all day does not spend the free write quota. Only gold is live: USD/JPY and NASDAQ
need a licensed (paid) real-time source.

Sessions and orders are written to Firestore as they happen; admins review them at
`/admin/practice`, where each session's trades are drawn on its candles (fetched again from
Binance) and a session can be deleted with its trades.

### News on the practice chart

The practice chart (and each session review) shows the economic news of the replayed days as
icons on the time axis, in the calendar's impact colors (red high, orange medium, yellow low).
Tapping one lists its releases with time, actual, forecast and previous figures. A release the
replay has not reached shows "Por publicarse" instead of its actual figure. Students switch the
news off and on in the indicators menu (kept in `users/{uid}/settings/chart`).

With dates hidden, a release shows only its impact ("Noticia de impacto alto") until the replay
reaches its time; then its name and figures show, never its date. Each evaluation's creator picks
how its chart shows the news while an attempt runs (`Evaluation.news`): revealed on time (the
default), only the impact, or none. `newsModeFor` in `core/models/market-news.ts` decides.

The calendar is INDAB's own, with no outside service: one `marketNews/{id}` document per
release, kept by trainers and admins at `/admin/news` (the "Noticias económicas" card). "Cargar
fechas oficiales 2026 y 2027" adds the official US schedules (BLS: payrolls, CPI, PPI, JOLTS, weekly
jobless claims; Federal Reserve: FOMC decisions and press conferences; BEA: GDP and PCE; Census:
retail sales) from `features/admin/news/official-schedule.ts`, converted from New York time. It
only adds the releases that are missing (fixed ids), so loading it again never undoes a change.
Add each new year's dates to that file. Operar's chart shows the same news, always on.

The scheduled function `newsActuals` (every 15 minutes, 8:00-15:45 New York, weekdays) fills the
actual figure, and the previous one when empty, of official releases from the last three days
once the agency publishes the reported period: BLS (payrolls, unemployment, CPI, PPI, JOLTS) and
BEA (advance GDP, core PCE), see `functions/src/news/figures.ts`. It never overwrites a typed
figure and marks its writes `updatedBy: auto:BLS|BEA` (the chart card names the agency). FRED is
not used: its terms forbid storing its data. Forecasts and the other releases are typed by staff.
Staff can also press "Traer datos de fechas pasadas" in /admin/news (callable `newsBackfill`,
trainers and admins) to fill every official release since May 2026 the same way; earlier 2026
releases stay typed, since the post-shutdown catch-up shifted their reported months. It needs two free keys in Secret Manager **before deploying the functions**:

- `BLS_API_KEY`: register at https://data.bls.gov/registrationEngine/ (key arrives by email).
- `BEA_API_KEY`: register at https://apps.bea.gov/API/signup/ (UserID arrives by email).

`firebase functions:secrets:set BLS_API_KEY --project indab-academy` (and the same for
`BEA_API_KEY`), or create them in the Secret Manager console.

### Long lists: filters and pages

The student's "Your sessions" list (10 per page) and `/admin/practice` (20 per page) read one
page at a time with Firestore cursors (`limit` + `startAfter`), filtered in the query by student
(staff only), free practice or one evaluation, status and start date, so a long history never
loads at once. Each combination of `uid`, `evaluationId` and `status` with `startedAt` has a
composite index in `firestore.indexes.json` (deploy them with the rules). The staff totals come
from one aggregation query (`count` + `sum`). Free-practice filtering matches `evaluationId ==
null`, so sessions logged before evaluations existed only show under "All". Evaluation rankings
and form results load every attempt (one per assigned student, needed to rank them) and filter
and page in the browser.

### Evaluations and ranking

Free practice is open at any time and builds each student's record. Trainers and admins also set
up **evaluations** at `/admin/evaluations`: a market and replay start shared by every student,
whether dates are hidden, a time limit (5 to 600 minutes), a window to start in, and the
assigned students. A student sees their evaluations above the practice setup and takes each one
once; a countdown runs and the attempt finishes by itself when the time is up (leaving the page
also ends it). The rules enforce the single attempt, the window, the settings and the time limit.
Results stay with the staff until a trainer publishes them.

`/academy/ranking` ranks only evaluations (Cris's choice: free practice is not ranked and stays
private to the student and staff): each published evaluation by the attempt's P/L, fewer
trades first on a tie.

### Mentorships

A **mentorship** groups students under one or more mentors (trainers or admins), with a start
date, an optional end date and an active flag. Admins manage them at `/admin/mentorships` and add
or remove each student's mentorships from `/admin/users` (a student can be in several). Forms and
practice evaluations can then be assigned to whole mentorships as well as to students picked by
name: students who join a mentorship later get what was assigned to it, and the ones who leave
stop getting it. Membership is stored on the student (`users/{uid}.mentorshipIds`) so the rules
can check it. The staff lists (practice review, evaluation results and form results) filter by
mentorship; the practice review filters the first 30 students of a mentorship (Firestore's `in`
limit), or one student. Inactive mentorships keep their students but are not offered for new
assignments. Trainers see the mentorships and their students but only admins change them.

### Mentor notes and notifications

Mentors leave **notes** on a student's practice sessions, evaluation attempts and form attempts
(the session review, and the grading panel of `/admin/forms/:id`). Admins write on anyone's work;
trainers (and admins) on the work of students in a mentorship they lead. The student reads them
under the same review (`/academy/practice`, `/academy/practice/sessions/:id`, `/academy/exams/:id`).

The **bell** in the header lists the latest 30 notifications with the unread count. Students are
told of a mentor's new note, an evaluation or form given to them, and published results.
Trainers and admins only hear of what they follow, chosen in `/profile` ("Notificaciones"):
everyone, mentorships, students, evaluations or forms, and which activity (a finished free
practice, a finished evaluation, a handed-in form). Nothing is followed until they pick it, so
nobody gets notifications they did not ask for. There is no server on the free plan, so whoever
causes an event writes the notification into each recipient's list from the browser: the rules
check that the event happened and that the sender may tell that person (e.g. the recipient
follows them), and the notification's id names the event, so each one arrives once.

### Mentor dashboard

`/admin/mentor` (the first `/admin` card) shows one mentorship at a time: trainers pick among the
ones they lead, admins among all. For a period (this week from Monday, the last 30 or 90 days) it
shows who practised, each student's sessions, closed trades, winning share and P/L, the group's
averages (P/L per active student, winning trades, form grades, evaluation P/L), and the published
forms and practice evaluations given to the group whose window touched the period, with who has
not handed them in. Practice is counted with aggregation queries per student (sessions: count and
sum of `pnl`; trades: a staff-only collection group query on `trades` by `uid`, `status` and
`closedAt`, with and without `pnl > 0`), so reads stay a handful per student however much they
traded. Links open the practice review filtered to the student (`?student=uid`), a form's results
and an evaluation's results (`/admin/evaluations?results=id`).

### Reviews (testimonials)

Students with academy access write one review of INDAB in `/profile` (stars, text, the name to
show and, if they want, their profile photo), stored at `reviews/{uid}`. Admins see them all at
`/admin/reviews` (the "Reseñas" card) and choose which ones the landing's testimonials show
("Mostrar en inicio"): the latest 12 picks, and no section at all while none is picked. An edit
by the author takes the review off the landing until an admin picks it again, so nothing
unreviewed reaches the public page. Visitors read only picked reviews (the rules check
`featured`); the landing loads them in the browser, so the prerendered page has none.

### Evaluation forms

Separate from the chart evaluations, trainers and admins build **evaluation forms**
(questionnaires) at `/admin/forms`: a total score and the score to pass, questions of four
types (one answer, several answers with optional partial credit, true/false, open answer) each
worth some points (the points must add up to the total before publishing), an optional time
limit, 1 to 3 attempts, a window and who takes it (every student, or the mentorships and students picked). Drafts stay
hidden. Students find them at `/academy/exams`, answer one question per screen (saved as they go,
handed in by them or when the time is up) and, once staff publish the results, see their best
grade, the points per question and the trainer's comments (and the right answers, if staff
choose to show them). Staff grade at `/admin/forms/:id`: closed questions come scored from the
answer key, open ones are graded by hand. The right answers live in `examKeys`, which students
cannot read until then. The suggested scores are computed in the staff browser, so no server
(Blaze plan) is needed.

`/calendar` (public, opened from the "Herramientas" page `/tools`; the old `/academy/calendar` redirects
here) embeds TradingView's free
[economic calendar widget](https://www.tradingview.com/widget-docs/widgets/calendars/economic-calendar/):
the scheduled news with forecast, previous and actual figures, updated live by TradingView, in
the site's language. Visitors filter it by economy (US and Japan by default) and impact, picked
with ForexFactory-style folders (red high, orange medium, yellow low). The widget is TradingView's
iframe, so its own impact bars cannot be restyled; a legend under the filters maps the bars to the
folders (TradingView has no gray "non-economic" level). Cris
wanted this at no cost, so there is no API, key or Blaze plan behind it; keep TradingView's
credit link under the widget. Paid APIs (Financial Modeling Prep, Trading Economics) were
weighed and left for later; their data needs an extra display license to show to students.

The chart is TradingView's [lightweight-charts](https://github.com/tradingview/lightweight-charts)
(Apache-2.0; its logo on the chart is the required attribution). P/L figures are computed in the
student's browser, so treat them as practice data, not as graded results. This also holds for
evaluations and the ranking: a determined student could write a made-up P/L from the browser's
developer tools, or look up the replay's dates; grading that cannot be gamed needs the replay
and P/L to run on a server (Cloud Functions, which need the Blaze plan).

## Funded accounts (Fondeos)

`/academy/funding` lets a trader follow their funded accounts (prop-firm evaluations, funded
accounts or their own broker account) toward a monthly goal, 10 % by default and set per account,
measured on the balance each month starts with. They log each day's closing balance by hand
(with withdrawals and deposits, which are not profit or loss); the page shows what is left to the
goal, how much per remaining trading day (Monday to Friday), the daily loss and maximum drawdown
against the account's limits (static or trailing floor) with a green, yellow or red light, the
evaluation's profit target, a balance chart, a calendar of results and the month-by-month history.

Admins turn the tool on per user in `/admin/users` (column "Fondeos", stored as
`enrollments/{uid}.funding`); admins always have it. Accounts are private: with **Compartir** on
the account page the owner picks which mentors and admins see it (`sharedWith`, up to 10, names
in `sharedNames`), their own mentorships' mentors listed first. The list comes from the
`fundingMentors` Cloud Function (students can't read staff profiles); nobody else on staff, admins
included, sees the account (Cris, 2026-12-07). The old all-mentors switch (`visibleToMentors`) no
longer grants access. Days live in the account document (`days` map), so a page
costs one read per account.

An account can list **capital sources** (`sources`, up to 10): investors with what each put in
(part of the account size; the rest counts as the trader's own) and the agreed return, either a
**fixed monthly %** of their capital (owed whether the month wins or loses) or a **% of the
profit** of their share of the capital (nothing in a losing month). The account page then shows
the month's split: what each investor is owed, the total and what the trader keeps, and warns
when the monthly goal does not cover the fixed returns (`funding-sources.ts`, `SourcesPanel`).

### Pepperstone sync (cTrader, read-only)

An account can also take its days from a Pepperstone account through the
[cTrader Open API](https://help.ctrader.com/open-api/): on the account page the owner presses
**Conectar con cTrader**, grants access on cTrader's own page (scope `accounts`, which can read
balances and history but never trade), comes back to `/academy/funding/broker` and picks which
cTrader account (demo or live) to follow. The server then writes each day's closing balance,
deposits and withdrawals into `days` (notes the trader wrote stay), once a day at 06:00 La Paz
(`brokerDailySync`, which runs in `southamerica-east1` because Cloud Scheduler has no Santiago location) and on **Sincronizar ahora** (at most every 5 minutes). Manual entry keeps
working; **Desconectar** stops the sync and keeps the days; **Quitar el acceso** forgets the
tokens. Exness has no public account API, so it stays manual.

- A new account can also start **Desde cTrader** in the "Nueva cuenta" form: after authorizing
  (cTrader sends the user back to `/academy/funding?new=ctrader`, which reopens the form), the
  user picks the cTrader account, `brokerPreview` fills in name, broker and start date (the day the
  cTrader account opened, up to a year back), and on save `brokerAttach` with `setup: true` reads
  up to a year of history and sets the size to the balance before the start (an account opened in
  that range takes its opening deposit as the size, not as a deposit).
- Code: `functions/src/broker.ts` (callables `brokerStart`, `brokerComplete`, `brokerPreview`,
  `brokerAttach`, `brokerSync`, `brokerEquity`, `brokerDetach`, `brokerUnlink`), `functions/src/broker/service.ts`,
  `functions/src/ctrader/` (OAuth, WebSocket JSON protocol, balance maths). Browser:
  `features/funding/broker-*`.
- **Equity en vivo** (Cris, 2026-12-15): while the owner has an active connected account open,
  the page calls `brokerEquity` about once a minute (only while the tab is visible). It reads the
  open positions (`ReconcileReq`) and their floating result (`GetPositionUnrealizedPnlReq`), same
  `accounts` scope, stores nothing, and the server answers from a 30-second cache per account.
  With open positions, the daily loss and drawdown meters use balance plus floating
  (`withLive` in `funding-metrics.ts`). A switch on the risk panel turns it off (kept per account
  in `localStorage`).
- Tokens are encrypted (AES-256-GCM, key derived from the Secret Manager secret
  `BROKER_TOKEN_KEY`, separate from the cTrader secret) in `brokerTokens/{uid}`,
  which no client can read. `users/{uid}/brokerLinks/ctrader` (owner-read) lists the linked
  cTrader accounts; `fundingAccounts.broker` is server-written (the rules refuse it from clients).
- The cTrader app's **Client ID** and **Secret** are Secret Manager secrets `CTRADER_CLIENT_ID`
  and `CTRADER_CLIENT_SECRET` (`firebase functions:secrets:set ...`); the app must list the
  redirect URI `https://indab-academy.web.app/academy/funding/broker` (and the firebaseapp.com
  one if used) and be approved by Spotware.
- `BROKER_TOKEN_KEY` must exist before deploying the functions. Create it once with 32 random bytes
  (PowerShell: `$b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b)`)
  and `firebase functions:secrets:set BROKER_TOKEN_KEY --project indab-academy`; keep it nowhere
  else. Tokens sealed earlier with the cTrader secret still open and are sealed again with this key
  the next time they are used or at the latest in the next daily sync, so changing the
  cTrader secret later does not unlink anyone once that has happened. Do not change
  `BROKER_TOKEN_KEY` itself: tokens sealed with it would stop opening and students would have to
  connect cTrader again.
- Locally and in e2e the Functions emulator uses a pretend cTrader (`CTRADER_FAKE=1`):
  `scripts/functions-emulator-env.mjs` writes the git-ignored `functions/.env.local` and
  `functions/.secret.local`. The emulator does not enforce App Check (the site skips it there).

### Operar (trading the user's own cTrader account)

`/academy/trade` ("Operar" card on `/tools`) lets a user trade their **own** cTrader accounts from
INDAB (Cris, 2026-12-09): the practice chart (drawings, indicators, draggable SL/TP lines) with
the account's real bars and prices, an order ticket (market, limit, stop, lots, SL/TP), quick
buy/sell buttons and the open positions and pending orders (close, cancel, move levels).

- Access: per user in `/admin/users` (`enrollments/{uid}.trading`); admins always. **Demo and live
  accounts for everyone with the tool** (Cris, 2026-12-15; during the pilot live was admins only).
  Live orders and closes ask first.
- The user agrees to a consent text (`CONSENT_VERSION`) and grants cTrader's `trading` scope in a
  link of its own: tokens in server-only `tradingTokens/{uid}`, accounts in owner-read
  `users/{uid}/brokerLinks/ctraderTrading`. The Fondeos link stays read-only and separate.
- One callable, `trade` (`{ action, ... }`, `functions/src/trading.ts`), so one warm server keeps
  one cTrader connection per host, signs accounts in once and keeps the streamed prices in memory
  (`functions/src/trading/live.ts`). The page asks for positions and orders every 2 s while visible,
  and for the price alone every second (`quote` action: answered from the server's stream in
  memory, its own limit of 15 per 10 s), so prices move without loading cTrader. Trading buttons
  say "Enviando a cTrader…" at once. Options `TRADING_CALLABLE` (1 CPU, concurrency 40, at most 2 instances). Access checks
  and tokens are cached for a minute, so polling reads no Firestore documents.
- Limits per user per 10 s on one server: 20 reads, 15 price reads, 6 trading actions (`RATE_LIMITS`, code
  `TOO_FAST`). Market orders need a price under 30 s old (`FRESH_QUOTE_MS`).
- Maintenance (Cris, 2026-12-12): cTrader and brokers (Pepperstone: short windows at weekends,
  times change at short notice) have scheduled maintenance. cTrader's `SERVER_IS_UNDER_MAINTENANCE`,
  `CH_SERVER_NOT_REACHABLE` and `CANT_ROUTE_REQUEST` are `BROKER_DOWN_CODES` (`functions/src/ctrader/protocol.ts`, mirrored in
  `core/models/broker-trading.ts`): the function answers `unavailable` with the code, Operar shows
  an amber maintenance notice (with "Intentar de nuevo" when the page could not load, gone at the
  next good read otherwise). A dropped connection (`CONNECTION`) keeps its own message.
- Order log (Cris, 2026-12-09): every order, close, SL/TP change and cancel, refused ones
  included, is written to `tradeLog/{id}` by the function (only the superadmin reads it, at `/superadmin/trade-log`,
  nobody writes it from the app). A failed log write never blocks the trade. Order entries keep
  the symbol name and lot size; closes and changes show them when the opening order is on the
  same page. Entries are kept until someone sets a TTL policy in the console.
- Partial take profits (Cris, 2026-12-21): buttons 1 to 4 on the ticket's take profit row (kept on
  that row so the ticket doesn't grow) pick how many TP, and each TP's row how much
  each closes (equal shares by default, the rest on the last one). The order goes to cTrader as one
  position or pending order per TP, each with its own TP and the shared stop loss, so cTrader closes
  each part by itself even with INDAB closed. Each part must be at least the symbol's minimum (4 TP
  need 0.04 lots of gold). The parts carry the cTrader comment `INDAB TP k/N #id`
  (`groupComment`/`parseGroup` in `functions/src/trading/convert.ts`), which a filled pending order
  keeps, so they stay together across reloads with nothing stored in Firestore. The server checks
  every part before sending the first; if cTrader refuses a later one, the earlier ones stay and the
  page says which failed. Operar draws them as one order (`chartTrades`: the lowest TP left leads
  with the entry and the stop loss for every part left; the others draw only `TP2`…`TP4`) and lists
  them as one row that opens to show the parts. Moving the stop loss or a pending entry moves it on
  every part, a TP only its own part; closing or cancelling the row closes every part, and each part
  has its own close. A pending order in parts can't change size (cancel and set it up again).
- Positions and orders of any symbol (gold, USDJPY, NASDAQ…) show with their own lots: the page
  fetches each symbol's details once.
- Symbol search (Cris, 2026-12-09): the symbol button opens a TradingView-like window
  (`features/trade/symbols/`) with search, tabs (favourites, recents, all, forex, metals,
  indices, crypto, energy, others; groups guessed from the name in `symbol-catalog.ts`) and a
  star per row. Favourites (max 30, quick buttons above the chart) and the last 5 symbols live in
  `users/{uid}/settings/trade`. Icons are images in `public/symbols/`: flags (flag-icons, MIT),
  coins (cryptocurrency-icons, CC0) and our own drawings for metals, indices and energy.
- Market dot by the symbol: green open, red closed, orange close only, grey disabled, with "opens
  in…" / "closes in…". The server reads cTrader's symbol schedule, holidays and trading mode
  (`functions/src/trading/market.ts`) and sends the status with every poll.
- Cris's one-time steps: in the cTrader Open API portal, the app's "Application usages" must
  include trading (otherwise cTrader answers "TRADE permission required"; ask
  support@ctrader.com), and the redirect URI `https://indab-academy.web.app/academy/trade/broker`
  (and the firebaseapp.com one if used) must be added.
- Cost: Cloud Run bills while a request runs; a few users polling stay inside the free tier
  (180,000 vCPU-seconds a month). Real streaming (WebSocket to the browser) would need an
  always-on server and is not built.
- e2e uses the pretend cTrader (`functions/src/trading/fake.ts`: always open, so tests never
  depend on market hours).
- The pretend cTrader keeps its books in a temporary JSON file shared by every Functions emulator
  worker (the emulator may serve one function from several processes; books kept in memory were
  lost between them and made the Operar e2e test fail at random).
- Chart types (Cris, 2026-12-11, Operar only): candles, hollow candles, volume candles, bars,
  Heikin Ashi, line, line with markers, step line, area, HLC area, baseline, columns and
  high-low, picked from the chart's toolbar (a sheet from the bottom on phones) and kept as
  `chartType` in `users/{uid}/settings/chart`. `features/practice/chart-types.ts` builds them:
  the candle series stays under the picked type, transparent, so order lines, drawings and the
  price scale work the same; volume candles, HLC area, high-low and columns are a custom series
  (`ShapeSeries`). Volume candles use cTrader's tick volume of each bar.

### Real-time prices and seconds candles (stream server, `liveCandles` flag)

Operar polls the `trade` function every second. Behind the `liveCandles` feature flag (Cris,
2026-12-29: open to everyone with Operar; the server checks the flag, Operar access and the
role too), an always-on server on a free-tier
Google Compute Engine e2-micro streams every price of the symbol on screen over a WebSocket and
builds 1 s, 5 s, 15 s and 30 s candles from cTrader's ticks. Code in `functions/src/stream/`, VM files
and the setup steps in [`deploy/stream/README.md`](deploy/stream/README.md). The page side is
`features/trade/live-stream.service.ts`; with `environment.streamUrl` empty (or the stream down)
Operar works exactly as before. The same server's cTrader connection (`CTraderHub`) is meant for
the INDAB Bot.

### Fondeos in real time (stream server, `liveFunding` flag)

Behind the `liveFunding` feature flag (Cris, 2026-12-29; starts "Solo superadmin"; the server
checks the flag, Fondeos access and the role too), the same server sends the funded accounts on
screen that are connected to cTrader about once a second: cTrader's balance, the open positions
(symbol, side, lots, profit) and their floating result (`functions/src/stream/funding.ts`, socket
message `funding`). The list shows "Total de cuentas en vivo" with one row per active account
(manual ones say "Sin tiempo real"); an account shows "Saldo en este momento" with its positions,
a dashed "Ahora" point at the end of the month's balance curve and, in the split, "Si cierras
ahora" apart from what is closed. The risk meters use it instead of the minute `brokerEquity`
polling. The page syncs the closed days by itself when it opens (last sync over 5 minutes ago) and
when a trade closes (waiting for the 5-minute gap between syncs); the "Sincronizar" button and the
06:00 sync stay (Cris). Manual accounts and people without the flag work as before. Page side:
`features/funding/funding-stream.service.ts`, `live-now.ts`, `live-accounts.ts`.

### INDAB Bot (copy trading between own cTrader accounts)

`/tools/bot` (Cris, 2026-12-28, v1.6; plan: https://claude.ai/artifact/RFdYdtyoJyeG4dusWLmkF2)
copies the trades of one of a person's Operar accounts (the master) into their OTHER own cTrader
accounts: entries, SL/TP changes, full and partial closes. Never another person's accounts
(Pepperstone cl. 1.20, ASFI). Since 2026-12-29 each person the `bot` flag lets in has their own bot.

- Who: the `bot` feature flag in `/superadmin/features` (default "Solo superadmin", plus testers;
  "Todos" opens it to everyone), checked by `firestore.rules` (`botAllowed()`) and by the server
  (`functions/src/copier/access.ts`), not only hidden. Each bot lives under `copiers/{uid}`
  (settings), with `copierAccounts/*` (owner writes), `copierCommands/*` (owner creates, even after
  losing access, so "Cerrar todo" still works), and `copierState/status`, `copierLinks/*`,
  `copierLog/*` written by the server alone. The superadmin reads every bot (`/superadmin` list).
  The bot uses the owner's own Operar token; the card on `/tools` is locked without Operar.
- The engine is `functions/src/copier/` (pure, unit tested with a fake broker): `sizing.ts` (lot
  rules balance/multiplier/fixed/risk, broker step/min/max, max lots, SL/TP by distance or price,
  partial close share), `events.ts` (master's ProtoOAExecutionEvent to opened/amended/closed),
  `engine.ts` (`CopierEngine`: modes off/dryRun/live, pause, late entries skipped, one retry with the
  same `clientOrderId`, "Cerrar todo", "Desvincular", reconcile after a restart), `store.ts`
  (Firestore) and `run.ts` (`startCopier`: heartbeat every 30 s, panic commands, one event at a time).
- It runs on the always-on server (`functions/src/stream/`, the real-time candles work), not as a
  Cloud Function (they can't hold the cTrader socket). Copies carry the label `INDAB:<master id>`.
  `server.ts` runs one bot per `copiers/{uid}` that is on and allowed (re-checked every 5 minutes),
  `ctrader.ts` (`HubCopier`) is the engine's broker on the hub's connection, `tokens.ts` renews each
  owner's Operar token 3 to 1 days
  before it runs out (the `trade` function renews only in the last day), and `watchdog.ts` (run by
  `priceAlertsCheck`) sends the owner a `copierDown` bell notification when their heartbeat stops
  for 5 minutes. Server steps (write permission, TTL) in
  [`deploy/stream/README.md`](deploy/stream/README.md#indab-bot-on-this-server).
- Golden rule: when in doubt the bot stops opening, but never closes a copy unless the master
  closed it or the superadmin pressed "Cerrar todo" (which needs CERRAR typed). Accounts start
  inactive and can't be turned on until "the firm allows copying" is ticked (signed with time and
  uid). Brakes per account: max lots, max open positions, daily loss %.
- Pilot: at least 1 week in simulation (`dryRun`: only the log), 1 week copying between demos, then
  live with minimum lots.

### Preguntar a la IA (Operar chart)

The "IA" button of the Operar chart (Cris, 2026-12-11: Operar only, never the practice, where it
would help in evaluations) picks a range of bars with two clicks, like TradingView's "Ask about
this range". A card beside it offers "Explicar este movimiento de precio", "Buscar eventos detrás
de este movimiento", "Analizar los técnicos de esta zona" and a box for one's own question
(`features/practice/chart-ai.ts`, inside `ReplayChart` when `[ai]="true"`).

- The page sends the range's bars (up to 600) and 300 bars before it to the callable `chartAsk`
  (`functions/src/ai.ts`). The server computes EMA 100/200, RSI 14 and ATR 14, merges long ranges
  into 120 rows, adds INDAB's own `marketNews` releases around the range (no third-party news) and
  asks a model to answer in the user's language, from that data only, as education (no buy/sell
  advice). Answers are plain text with bullets and bold, rendered as elements, never as HTML.
- Models, all free tiers, tried in order (`GEMINI_MODELS`, `GROQ_MODELS` in
  `functions/src/ai/providers.ts`): Gemini first, Groq when Gemini is at its limit or down. When a
  model is retired its API answers 404 and the next is tried; update the lists then.
- Same people as Operar (admins, or `enrollments.trading`). Daily limit per user (La Paz day):
  the day's budget (`DAILY_BUDGET`, 1000 questions) shared equally among the users with Operar
  (Cris, 2026-12-11), never under 5 nor over 50 (count re-read hourly); admins 60. Counted in
  server-only `aiUsage/{uid}`; a question no model answered is given back.
- History ("Mis preguntas a la IA", Cris 2026-12-11): `chartAsk` saves each answered question in
  `users/{uid}/aiQuestions` (symbol, timeframe, range, question, answer) and keeps the newest 25
  (`HISTORY_KEEP`). Only the owner reads them and may delete one; nobody else, admins included.
  The clock button in the card (or "Historial" in the range hint) lists them; picking one sends
  the chart to its symbol and timeframe (`aiGoTo`, the page loads older bars back to the range),
  marks the range again and shows the saved answer, with a box to keep asking.
- Two free keys in Secret Manager **before deploying the functions**:
  - `GEMINI_API_KEY`: in https://aistudio.google.com/apikey, "Create API key" in a **new Google
    Cloud project without billing** (never `indab-academy`, which has billing: a key there would
    be on the paid tier). Without billing the free tier can only answer 429 past its limit, never
    charge. On the free tier Google may use the prompts to improve its products; they hold only
    prices, indicators and calendar figures (no names or account data).
  - `GROQ_API_KEY`: sign up at https://console.groq.com (free plan, no card), "API Keys" > "Create
    API Key".
  - `firebase functions:secrets:set GEMINI_API_KEY --project indab-academy` (and the same for
    `GROQ_API_KEY`), or create them in the Secret Manager console.
- Emulator and e2e: `AI_FAKE=1` (`scripts/functions-emulator-env.mjs`) answers with
  `FakeProvider`, so tests need no keys.

### Mi estrategia (sources, drawing review, plan checklist, AI drawings)

Cris, 2026-12-12: the chart AI answers from the user's own strategy, like NotebookLM.

- **Sources** (`features/strategy/`, window `StrategyWindow` from the card's "Mi estrategia" chip
  or the range hint): up to five per user in `users/{uid}/strategySources/s1..s5` (the rules
  allow only those ids): a PDF (up to 5 MB, its text read **in the browser** with pdf.js, each
  page marked `[page N]`), pasted text or a note. Only the text is stored (up to 40,000
  characters each), so there is no Firebase Storage and no extra cost. Admins publish up to five
  of INDAB's in `strategySources/i1..i5` (read by everyone with Operar); each user can turn
  INDAB's off (`users/{uid}/settings/strategy.useOfficial`) and each source on or off.
- **Digest**: after adding one, the page calls `strategyDigest`, which asks the model for a
  summary and the rules a checklist can check (with their page) and writes them (`status`
  pending → ready or failed). It counts as one question of the daily limit. The user can edit
  the rules afterwards; the summary and status only the server writes.
- **Answers**: `chartAsk` now always asks for JSON (`ANSWER_FORMAT` in
  `functions/src/ai/strategy.ts`): `text` citing the sources as [1], [I1]; `review` (the user's
  drawings in the range, each ok/warn/bad with a note and the corrected points); `checklist` +
  `verdict` ("¿Cumple mi plan?"); `draw` (drawings the AI suggests: level, zone, Fibonacci, line,
  arrow, long/short with stop). `parseAnswer` keeps only known drawings and sources, snaps times
  to the bars and refuses prices far off the chart or positions the wrong way round. The enabled
  sources go in the prompt (100,000 characters in all at most). Two new ready questions: "Revisar
  mis dibujos" and "¿Cumple mi plan?".
- **Drawings on the chart**: the AI's suggestions show dashed and numbered in purple until the
  user keeps them (one, or all) or discards them; kept ones become normal drawings (saved per
  symbol). "Corregir en el gráfico" moves a reviewed drawing to the AI's points, with "Deshacer".
- The history keeps every part of an answer, so a saved one shows its review, checklist and
  drawings again.

## Superadmin panel

`/superadmin` (Cris, 2026-12-11) gathers the technical tools only the superadmin needs. Admins
reach it from a card on `/admin` that only the superadmin sees; the guard is `superAdminGuard` and
the rules (`isSuperAdmin()`) are the real lock.

- **Comprobar servidor:** the `health` check of [Cloud Functions](#cloud-functions).
- **Funciones en desarrollo** (`/superadmin/features`): feature flags in `config/features`. Each
  part of the app (`FEATURE_KEYS` in `core/models/feature-flags.ts`: material, practice, exams,
  ranking, Fondeos, Operar, "Preguntar a la IA", reviews) is shown to **Todos** (default),
  **Equipo** (trainers and admins), **Solo admins** (in development) or **Solo superadmin**
  (Cris, 2026-12-12: not even the other admins). Admins see everything else (Cris, 2026-12-04).
  **Personas de prueba**: per feature, up to 30 accounts picked by name or email (`testers` map of
  uids) see it whatever its mode, for testing. `FeatureFlags` (`core/features`) listens to the one document for
  signed-in users (one read, then one per change); `featureGuard(key)` sends people away from a
  hidden page and `flags.shown(key)` hides cards and buttons. Hiding is for the screens only: each
  feature's own rules still decide who reads its data. Public pages (landing, `/eleva`,
  `/calendar`) have no flags, so visitors never load Firestore for them. A new flag: add the key,
  its texts in `featureFlags.items` (three languages), the key in `testerLists` of
  `firestore.rules`, the guard and `shown()` where it appears.
- **Errores de la app** (`/superadmin/errors`): `ErrorReporter` (`core/errors`) writes the errors
  signed-in people run into to `appErrors`: uncaught errors from `AppErrorHandler` (`app`) and
  Cloud Function calls that fail with `internal`, `unknown`, `unavailable`, `deadline-exceeded` or
  `data-loss` (`server`, with the function name). At most 10 per page load and each message once,
  so a loop can't flood the quota; visitors are skipped. It costs nothing beyond Firestore's free
  quota and needs no Cloud credentials. Loaded on request only (button "Actualizar"); entries can
  be deleted one by one or a page at a time.
- **Registro de órdenes** (`/superadmin/trade-log`): the "Operar" order log.
- **Full server logs:** a link to Google Cloud's Logs Explorer for the project (errors first). The
  app holds no Cloud credentials; Cris opens it with the project's Google account.

## Cloud Functions

Since December 2026 the project is on the **Blaze** plan, so it can run server code: things the
browser must not do, like holding a broker's client secret. The code lives in `functions/` (Node
24, TypeScript, its own `package.json`); `functions/src/index.ts` exports what gets deployed.

- **Where and how much:** `southamerica-west1`, next to Firestore. Each function has a small
  instance cap (`functions/src/options.ts`) so a flood of calls can't turn into a bill, 256 MiB and
  a 30 s timeout. Blaze keeps a monthly free tier (requests and CPU time), which INDAB's traffic
  should stay inside. Old build images are deleted after 1 day (cleanup policy set by the deploy).
- **App Check:** functions that do real work use `SECURE_CALLABLE`, which refuses calls without a
  valid App Check token. `health` is the exception: any signed-in user can call it, and it reports
  whether App Check verified the call.
- **Checking it:** in the **Panel de superadmin** (`/superadmin`), the superadmin has a
  **Comprobar servidor** button that calls `health` and shows whether the server answers and
  whether App Check verified the visit (it left `/admin` on 2026-12-11: too technical for admins).
- **Locally:** `npm run emulators` builds the functions and starts them with Auth and Firestore
  (with the pretend cTrader, see [Pepperstone sync](#pepperstone-sync-ctrader-read-only)). The app
  in development calls the emulator on port 5001.

One-time setup in the console (owner account):

1. **Budget:** [Billing > Budgets & alerts](https://console.cloud.google.com/billing/budgets): a
   monthly budget (for example $5) with email alerts at 50%, 90% and 100%. Firebase can also pause
   selected services when the budget is reached (Firebase console > Usage and billing).
2. **APIs:** enable Cloud Functions, Cloud Build, Artifact Registry, Cloud Run, Eventarc,
   Firebase Extensions, Cloud Billing, Cloud Resource Manager, Cloud Scheduler (daily broker sync)
   and Secret Manager for `indab-academy`. `firebase deploy --only functions` checks all of
   them (Eventarc even for callable-only code) and the CI account can't enable APIs itself; a
   first manual `npm run deploy:functions` from an owner account offers to enable them.
3. **Roles for CI:** in [IAM](https://console.cloud.google.com/iam-admin/iam?project=indab-academy),
   add to the `github-action-...` service account: **Cloud Functions Admin**, **Cloud Run Admin**,
   **Service Account User**, **Artifact Registry Administrator** (for the cleanup policy) and
   **Firebase Extensions Viewer**, plus **Secret Manager Admin** and **Cloud Scheduler Admin** for
   the broker sync. The secrets a function declares must exist before it is deployed.
4. **Turn on CI deploys:** GitHub **Settings > Secrets and variables > Actions > Variables**:
   `DEPLOY_FUNCTIONS` = `true`.
5. **App Check:** in [Fraud Defense](https://console.cloud.google.com/security/recaptcha?project=indab-academy)
   (formerly reCAPTCHA Enterprise; reCAPTCHA Classic is deprecated) create a score-based website
   key for `indab-academy.web.app` and `indab-academy.firebaseapp.com`, register the web app with
   it in **Firebase console > App Check > Fraud Defense**, and put the **key ID** (public) in
   `environment.appCheckSiteKey`. Free up to 10,000 assessments a month. Watch the metrics for a
   few days, then enforce it for Firestore.

## Scripts

| Command                    | What it does                                                |
| -------------------------- | ----------------------------------------------------------- |
| `npm start`                | dev server (`ng serve`) at http://localhost:4200            |
| `npm run emulators`        | Auth + Firestore emulators with the Emulator UI             |
| `npm run build`            | production build to `dist/indab-web-app/browser`            |
| `npm run watch`            | development build in watch mode                             |
| `npm test`                 | unit tests (Vitest), watch mode                             |
| `npm run test:ci`          | unit tests once, with coverage                              |
| `npm run test:rules`       | Firestore security rules tests against the emulator         |
| `npm run test:functions`   | Cloud Functions unit tests                                  |
| `npm run test:e2e`         | end-to-end browser tests (Playwright) against the emulators |
| `npm run test:all`         | all test suites                                             |
| `npm run build:functions`  | compile `functions/` to `functions/lib`                     |
| `npm run deploy:rules`     | deploy Firestore rules and indexes                          |
| `npm run deploy:functions` | deploy Cloud Functions                                      |
| `npm run deploy`           | build and deploy to Firebase Hosting                        |
| `npm run check:csp`        | after a build: inline scripts are allowed by the CSP        |
| `npm run check:security`   | probe the live site's protections (`-- --strict` to fail)   |

## Project structure

```
src/app/
  core/firebase/   Firebase app, Auth, Firestore and Cloud Functions providers (DI tokens)
  core/auth/       AuthService (signals) and route guards
  core/models/     Firestore document types
  core/i18n/       translations (es, en, pt), I18n service, title strategy, localDate pipe
  core/loading/    LoadingService: what the page loader waits for
  features/        landing, auth, academy, repository, eleva, admin
  shared/layout/   header
  shared/language/ language switcher (flag menu) and flags
  shared/loader/   page loader (the logo bouncing), shown on start, navigation and data loads
public/            logo, favicons and app icons (made from the logo's mark), manifest
src/environments/  environment.ts (indab-academy) and environment.development.ts (emulators)
functions/         Cloud Functions (Node 24, TypeScript), deployed from CI
firestore.rules    security rules (tested in tests/firestore.rules.test.ts)
e2e/               Playwright end-to-end tests and emulator seeding helpers
CLAUDE.md          conventions for Claude Code; the project skill lives in .claude/skills/indab-dev
```

## Troubleshooting

- **`npm install` warns `EBADENGINE` or `ng` says the Node.js version is unsupported**: upgrade to
  Node 24.15+ (see Requirements), delete `node_modules` and run `npm install` again.
- **Emulators fail with "Could not spawn `java -version`"**: install Java 21+ and reopen the terminal.
- **Port 8080 / 9099 / 4000 already in use**: stop the other process or change the ports in `firebase.json`
  (and the emulator hosts in `src/app/core/firebase/firebase.providers.ts`).
- **Sign-in works but `/academy/material` redirects to `/academy`**: the user has no `enrollments/{uid}` with
  `academy: true` (or is not an admin).
- **PowerShell blocks `npm`/`npx` scripts**: run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once.
