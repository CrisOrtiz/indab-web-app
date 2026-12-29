---
name: indab-dev
description: Conventions for building the INDAB web app (Angular 22 + plain Firebase SDK). Use before adding or changing features, Firestore collections, security rules, routes or UI in this repo, including the landing page, learning-material repository, academy and Eleva Inversiones modules.
---

# Building the INDAB web app

The app serves two businesses:

- **INDAB Academy**: trading school. Public landing, accounts, academy area for students, and a
  learning-material repository that only enrolled students can open.
- **Eleva Inversiones**: INDAB's investment arm. Pools investor money, trades it and pays monthly
  returns. Public info page plus a private investor area.

## Stack (do not change without asking)

- Angular 22.2: standalone components, signals, `inject()`, `@if`/`@for` control flow,
  lazy `loadComponent` routes, SCSS. Unit tests run on Vitest through `ng test`; end-to-end
  tests on Playwright against the emulators.
- Firebase JS SDK 13, modular API, **no AngularFire** (it lags behind Angular releases).
- Firebase project `indab-academy` (Firestore in `southamerica-west1`). Local dev uses the
  emulators with project `demo-indab` (`environment.development.ts`, `useEmulators: true`).
- Node `^24.15.0` or `^22.22.3`; Java 21+ for the emulators. Cris develops on Windows + VS Code,
  so keep scripts cross-platform (no bash-only npm scripts).

## Firebase access

Inject the instances through the tokens in `src/app/core/firebase/firebase.providers.ts`:

```ts
import { FIRESTORE, FIREBASE_AUTH } from '../../core/firebase/firebase.providers';

private readonly firestore = inject(FIRESTORE);
```

Then call the modular SDK directly (`collection`, `query`, `where`, `onSnapshot`, `getDocs`, ...).
Never call `getFirestore()`/`getAuth()` elsewhere, or the emulator wiring is skipped.

The Firestore SDK is lazy (it was half of the first download): `FIRESTORE_LOADER.load()` imports
it, and `AuthService` loads it before the guards admit a signed-in user, so services of guarded
pages can `inject(FIRESTORE)`; `preloadFirestore` starts the download on login/register. Never
import `firebase/firestore` values (use `import type`) in code of the main bundle
(`app.config.ts`, `core/auth`, `shared/layout`, public pages); a public page that needs data
awaits `inject(FIRESTORE_LOADER).load()`. Check `ng build`'s initial size (about 440 kB) after
touching startup code.

### Quota and abuse (Blaze plan since 2026-12, aim for $0)

The project moved to the Blaze plan in December 2026 (for Cloud Functions). The free quotas still
apply (Firestore 50k reads and 20k writes a day), but going over now BILLS instead of stopping the
app until midnight Pacific time, so every rule below matters more. Cris still wants $0: stay inside
the free quotas and ask before anything that costs money. The web API key is public, so anyone
can call Firestore directly. So:

- Anything a visitor (or any signed-in account) can read must be cheap and bounded: query only
  what the page shows with `limit()`, and make the rule refuse bigger lists
  (`request.query.limit <= N`, see `reviews`). Public data that repeats per visit goes through a
  short browser cache (`FEATURED_REVIEWS`, ten minutes).
- Staff-only screens may read whole collections, but prefer aggregations and pagination.
- App Check (Fraud Defense, i.e. reCAPTCHA Enterprise; Classic v3 is deprecated) is wired in `core/firebase/app-check.ts` and starts with the
  Firestore SDK once `environment.appCheckSiteKey` is set; it is off while that is empty.
  Enforcement is switched on in the Firebase console, after its metrics show real traffic
  passing.
- Cloud Functions live in `functions/` (Node 24, TypeScript, ESM, own `package.json`). Every
  function passes its options from `functions/src/options.ts`: region `southamerica-west1` (same
  as Firestore; `core/firebase/functions.ts` must match), a small `maxInstances` cap so a flood of
  calls can't run up a bill, and `SECURE_CALLABLE` (`enforceAppCheck: true` when deployed, off in
  the emulator, which has no App Check) for anything that does real work. Only `health` skips App Check, on purpose (it reports whether tokens arrive). Pass
  options per function, not with `setGlobalOptions` (ES imports run before it). The browser calls
  them through `inject(CLOUD_FUNCTIONS).call(name, data)`, which lazy-loads the Functions SDK and
  loads Firestore first so App Check is running. Secrets (e.g. broker client secrets) go in Secret
  Manager via `defineSecret`, never in the repo or Firestore. Pure logic is exported and unit
  tested (`npm run test:functions`); the e2e suite runs the Functions emulator too.
- `firebase.json` sends security headers on every response: HSTS, `nosniff`, referrer policy,
  permissions policy, COOP `same-origin-allow-popups` (Google sign-in popup) and an enforced CSP
  (`frame-ancestors`, `object-src`, `base-uri`, `form-action`, `upgrade-insecure-requests`, plus
  `script-src`/`connect-src`/`frame-src` allowlists: TradingView, YouTube/Vimeo/Drive/Canva frames,
  Google sign-in, reCAPTCHA, Binance). It was measured report-only from v1.5.29 and enforced after
  an empty violation log (Cris, 2026-12-14). Blocked loads reach the superadmin error log as source
  `csp` (`ErrorReporter.watchCsp`). A new external script, frame or connection needs its host in
  that header, or it is blocked. Inline scripts are allowed by hash:
  after changing one in `src/index.html`, `npm run check:csp` (CI runs it) prints the new hash.
  Angular's `autoCsp` can't be used (it refuses SSR/prerender).
- Callable functions answer browsers only from the live site (`ALLOWED_ORIGINS` in
  `functions/src/options.ts`, CORS); the emulator answers any page.
- New passwords use `newPasswordValidators` (`features/auth/password-rules.ts`: 8+ characters,
  letters and numbers), matching the Firebase Auth password policy.
- `npm run check:security` probes the live site (HTTPS, headers, App Check, CORS, Auth
  settings); CI runs it with `--strict` after every deploy and `security-check.yml` weekly.
- GitHub Actions are pinned to commit SHAs (`# vX.Y.Z` comment); Dependabot proposes monthly
  grouped updates (`.github/dependabot.yml`).

For the current user, use `AuthService` (`src/app/core/auth/auth.service.ts`):
`user()`, `profile()`, `enrollment()`, `isLoggedIn()`, `isAdmin()`, `hasAcademyAccess()`, and
`whenReady()` before reading them in guards. Add new per-user state there only if it is global;
otherwise create a feature service.

## Access model

| Collection                                                                       | Read                                                                                                            | Write                                                                                                                                                                                                                                                                                                                |
| -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users/{uid}`                                                                    | owner, staff                                                                                                    | owner creates as `student`, edits `displayName`, `photoURL`, `birthDate`, `whatsapp`, sets `legal` (server time); admins change `role` and `mentorshipIds` of others only; trainers a student's `mentorshipIds`                                                                                                      |
| `users/{uid}/sessions/{id}`                                                      | owner                                                                                                           | each browser records itself; owner sets `revoked` once, deletes; admins delete                                                                                                                                                                                                                                       |
| `enrollments/{uid}` `{academy, courses[], funding?, updatedAt, updatedBy}`       | owner, staff                                                                                                    | admins (shape validated); trainers only turn `academy` on for a student (leaving `funding` as it was); `funding` is admin-only                                                                                                                                                                                       |
| `courses/{id}`                                                                   | everyone if `published`, admins                                                                                 | admins                                                                                                                                                                                                                                                                                                               |
| `courses/{id}/lessons/{id}`                                                      | enrolled in course or academy access                                                                            | admins                                                                                                                                                                                                                                                                                                               |
| `materials/{id}`                                                                 | academy access: staff all, students published + for everyone or assigned (`assignedTo`)                         | trainers and admins                                                                                                                                                                                                                                                                                                  |
| `investors/{uid}` (Eleva)                                                        | owner, admins                                                                                                   | admins                                                                                                                                                                                                                                                                                                               |
| `mentorships/{id}`                                                               | staff; members (`users/{uid}.mentorshipIds`)                                                                    | admins (shape validated)                                                                                                                                                                                                                                                                                             |
| `evaluations/{id}`                                                               | staff, assigned students (by uid or mentorship)                                                                 | staff (shape validated)                                                                                                                                                                                                                                                                                              |
| `practiceSessions/{id}` + `/trades/{id}`                                         | owner, staff (trades also as a collection group); attempts at published evaluations to academy access (ranking) | owner (academy access) while active; evaluation attempts `{evaluationId}_{uid}` once, inside the window and time limit (+ `extraMinutes`, raised only by staff); trades closed once; admins delete, staff delete evaluation attempts; owner deletes active free practice with `tradeCount` 0 and its unfilled orders |
| `evaluations/{id}/adjustments/{id}`                                              | staff                                                                                                           | staff create only (who, kind, minutes, reason); never edited or deleted                                                                                                                                                                                                                                              |
| `evaluations/{id}/rubrics/{uid}`                                                 | staff; the student once `resultsPublished`                                                                      | staff (5 criteria, ints 1-5, signed)                                                                                                                                                                                                                                                                                 |
| `evaluations/{id}/grades/{uid}`                                                  | staff; assigned students once `resultsPublished`                                                                | staff (score, parts 0-100, verdict, failedBy, signed)                                                                                                                                                                                                                                                                |
| `examForms/{id}`                                                                 | staff; published + assigned to students                                                                         | staff (shape validated; no answers stored here)                                                                                                                                                                                                                                                                      |
| `examKeys/{examId}`                                                              | staff; students once `resultsPublished && showAnswers`                                                          | staff                                                                                                                                                                                                                                                                                                                |
| `examSubmissions/{examId}_{uid}_{n}`                                             | owner, staff                                                                                                    | owner (academy access): attempt n ≤ `maxAttempts`, in window, previous handed in; saves until deadline + 2 min                                                                                                                                                                                                       |
| `examGrades/{submissionId}`                                                      | staff; student once `resultsPublished`                                                                          | staff, for an existing submission                                                                                                                                                                                                                                                                                    |
| `mentorNotes/{id}`                                                               | staff; the student it is about                                                                                  | admins; staff who mentor one of the student's mentorships (`mentorshipId`); on the student's own session or form attempt; author edits, author or admin deletes                                                                                                                                                      |
| `users/{uid}/notifications/{id}`                                                 | owner                                                                                                           | the sender, once per event (id `{type}_{refId}`, `note_{noteId}`); rules check the event and that the sender may tell the owner; owner marks read, deletes                                                                                                                                                           |
| `users/{uid}/settings/notifications`                                             | owner                                                                                                           | trainers and admins, their own                                                                                                                                                                                                                                                                                       |
| `users/{uid}/settings/chart`                                                     | owner                                                                                                           | everyone, their own (indicators, `news`, look, Operar's `chartType`, favourites, `paneSizes`)                                                                                                                                                                                                                        |
| `users/{uid}/chartDrawings/{symbol}`                                             | owner                                                                                                           | owner (Operar drawings per symbol, <= 200, debounced writes)                                                                                                                                                                                                                                                         |
| `marketNews/{id}`                                                                | academy access                                                                                                  | trainers, admins (`/admin/news`)                                                                                                                                                                                                                                                                                     |
| `reviews/{uid}`                                                                  | author, admins; everyone once `featured`                                                                        | the author with academy access (any edit sets `featured` false); admins only `featured`/`featuredAt`/`featuredBy`; author or admin deletes                                                                                                                                                                           |
| `users/{uid}/fundingAccounts/{id}`                                               | owner, admins; trainers if `visibleToMentors` (also as a collection group)                                      | owner while `hasFunding()` (shape validated, `days` map); owner or admin deletes                                                                                                                                                                                                                                     |
| `tradingTokens/{uid}`                                                            | nobody (server-only)                                                                                            | the `trade` Cloud Function (cTrader `trading` scope tokens + consent)                                                                                                                                                                                                                                                |
| `users/{uid}/brokerLinks/ctraderTrading`                                         | owner                                                                                                           | the `trade` Cloud Function                                                                                                                                                                                                                                                                                           |
| `tradeLog/{id}`                                                                  | superadmin                                                                                                      | the `trade` Cloud Function (audit log of every trading action)                                                                                                                                                                                                                                                       |
| `copiers/{uid}`, `.../copierAccounts/{ctid}`                                     | owner, superadmin                                                                                               | owner if `botAllowed()` (`bot` flag mode or testers; INDAB Bot settings and copy accounts; firm rules check signed with time + uid)                                                                                                                                                                                  |
| `copiers/{uid}/copierState/status`, `.../copierLinks/{id}`, `.../copierLog/{id}` | owner, superadmin                                                                                               | the INDAB Bot server only (heartbeat, master -> copies, audit log with TTL `expireAt`)                                                                                                                                                                                                                               |
| `copiers/{uid}/copierCommands/{id}`                                              | owner, superadmin                                                                                               | owner creates `closeAll` (with `confirm: CERRAR`) or `unlinkAll`, even without access; the server marks it done                                                                                                                                                                                                      |
| `config/features`                                                                | every signed-in account                                                                                         | the superadmin (feature flags: `flags` map of `on`/`staff`/`admins`/`superadmin`, `testers` uids per feature)                                                                                                                                                                                                        |
| `appErrors/{id}`                                                                 | superadmin                                                                                                      | each signed-in person, about themselves (`ErrorReporter`: bounded texts, server time); the superadmin deletes                                                                                                                                                                                                        |
| `aiUsage/{uid}`                                                                  | nobody (server-only)                                                                                            | the `chartAsk` Cloud Function (daily count of "Preguntar a la IA" questions)                                                                                                                                                                                                                                         |
| `users/{uid}/aiQuestions/{id}`                                                   | owner reads and deletes                                                                                         | the `chartAsk` Cloud Function (the user's last 25 "Preguntar a la IA" questions and answers)                                                                                                                                                                                                                         |
| `users/{uid}/strategySources/{s1..s5}`                                           | owner                                                                                                           | owner with Operar (`hasTrading()`): creates pending (text <= 40,000, no summary/rules), edits `title`, `enabled`, `rules`; `strategyDigest` writes summary, rules, status                                                                                                                                            |
| `users/{uid}/settings/strategy`                                                  | owner                                                                                                           | owner (`useOfficial`)                                                                                                                                                                                                                                                                                                |
| `strategySources/{i1..i5}`                                                       | users with Operar                                                                                               | admins (same shape as the user's)                                                                                                                                                                                                                                                                                    |
| `follows/{kind}/subjects/{id}/followers/{uid}`                                   | that staff member; students, the lists that concern them                                                        | that staff member (`types` of activity)                                                                                                                                                                                                                                                                              |

Rules helpers in `firestore.rules`: `signedIn()`, `isOwner(uid)`, `isAdmin()`, `isStaff()`
(trainers and admins), `emailVerified()`, `hasAcademyAccess()`, `hasFunding()` (admins, or `enrollments/{uid}.funding`) (staff count as having it; needs
a verified email), `isEnrolledIn(courseId)`, `myMentorships()` and `assignedTo(data)` (in
`studentIds` or one of `mentorshipIds`; use it for anything assigned to students). Tests sign in with `email_verified: true` unless
they pass `as(uid, false)`.
Everything not matched is denied. Trainers run evaluations and evaluation forms, grade and review practice, open the
academy to students and put students in mentorships; roles, revoking access, managing mentorships and deleting practice
stay admin-only.

Guards in `src/app/core/auth/auth.guards.ts`: `authGuard` (signed in), `guestGuard`
(signed out), `enrolledGuard` (academy access), `staffGuard` (trainer or admin), `adminGuard` (admin role; the superadmin counts as admin, see README), `superAdminGuard` (the superadmin only: `/superadmin/*`), `fundingGuard` (`AuthService.hasFunding()` or staff), `tradingGuard` (`AuthService.hasTrading()`: admins or `enrollments/{uid}.trading`).
All but `guestGuard` first send users with an `AuthService.setupStep()` (`verifyEmail`, then
`details` while `users/{uid}.birthDate` is missing, then `legal` while `users/{uid}.legal.version`
is not `LEGAL_VERSION`) to `/account-setup` (`setupGuard`); a new guarded page gets that for free.
E2e `createUser()` seeds verified users with a birth date and the current legal texts accepted
(`legal: null` for none); a spec that rewrites a whole profile keeps `legal: acceptedLegal()`.
`AuthService.isStaff()` mirrors `isStaff()`. `/login` and `/register` share `<app-google-button>` (`shared/google-button`,
official "G"); sign-up offers it first, above the email form (Cris, 2026-11-09), and Google
sign-ups go on to `/account-setup` for the birth date. Guards are UX only; the rules are the security.
Users can never grant themselves a role, enrollment or investor data from the client.

## Layout and conventions

```
src/app/core/firebase/   DI tokens + provideFirebase()
src/app/core/auth/       AuthService, guards
src/app/core/models/     Firestore document interfaces (one file per domain)
src/app/core/i18n/       I18n service, messages/{es,en,pt}.ts, title strategy, localDate pipe
src/app/features/<name>/ one folder per feature; components named without suffix (Landing, Academy)
src/app/shared/          reusable UI (layout/header, ...)
src/styles.scss          global tokens: --color-*, --radius, --max-width, .container, .btn
```

- File names: `feature.ts`, `feature.html`, `feature.scss`, `feature.spec.ts` (Angular 20+
  style, no `.component` suffix). Inline templates are fine for small components.
- Selectors prefixed `app-`. Prefer `protected readonly` for template-only members.
- State: signals and `computed`; convert Firestore listeners to signals in a service and
  unsubscribe on destroy (`DestroyRef`).
- Model types: `Timestamp` from `firebase/firestore` for dates; write with `serverTimestamp()`.
- Styling: black and white brand (logo `public/logo.jpg`, tagline "Conocimiento. Disciplina.
  Estrategia. Resultados."). Use the CSS variables in `src/styles.scss`, not hard-coded colors.
- Light and dark mode (Cris, 2026-10-27): `ThemeService` (`core/theme`) puts `data-theme` on
  `<html>` and `styles.scss` swaps the tokens under `:root[data-theme='dark']`. Users pick
  device / light / dark in the header's account menu (`<app-theme-options>`, `shared/theme`);
  the choice is kept in localStorage (`indab.theme`) and a script in `index.html` applies it
  before the first paint (no flash on prerendered pages). Visitors follow their device. Every
  new color must work in both: use the tokens (`--color-band*` for black bands, which stay black
  in dark mode); a component style that needs its own dark rule uses
  `:host-context([data-theme='dark'])`. Canvas code reads the tokens with `getComputedStyle`
  and re-reads them when `ThemeService.theme()` changes (see `ReplayChart.applyColors`). The
  logo image is inverted in dark mode.
- UI text is translated: es-419 (default), en-US, pt-BR. Never hard-code copy in a template or
  component. Add each text to `core/i18n/messages/es.ts` and its translation to `en.ts` and `pt.ts`
  (same keys, or the build fails); read it with `inject(I18n).messages()` (`@let t = ...` in
  templates). Texts with values are functions. Dates go through the `localDate` pipe; numbers
  stay en-US (`1,250.00`). Route `title`s are keys of `messages.titles` (ending in `| INDAB`).
  Firestore content is not translated. Code, comments, commits in English. See README "Languages".
- Time zone (Cris, 2026-11-03): dates and chart times show in the user's zone, La Paz
  (`America/La_Paz`) unless they pick another in /profile (`TimeZoneService`, `core/time-zone`,
  kept in localStorage `indab.timeZone`). The `localDate` pipe applies it by itself, so do not
  pass a zone; `datetime-local` inputs go through `toLocalInput`/`fromLocalInput` with the zone.
  Unit tests run with the zone set to UTC (`src/test-setup.ts`).
- Loading: `AppLoader` (`shared/loader`) shows the logo bouncing while the app starts (static copy
  in `index.html`, styles in `styles.scss`), while the router navigates and while
  `LoadingService` tracks something. Wrap page reads with `loading.track(promise)` (or
  `begin()`/end for listeners until their first snapshot); leave background work untracked
  (e.g. `loadCandles(..., { background: true })` for the replay's next chunk). Favicons and app
  icons in `public/` are cut from the logo's mark (the M with the arrow).
- Installable app (PWA, README "Installable app"): service worker in production builds only;
  `ngsw-config.json` caches the app's own files, never Firestore/Auth/market data. Keep new
  public files cacheable by its globs and keep `ngsw-worker.js`/`ngsw.json` `no-cache` in
  `firebase.json`. The worker scripts get their own short CSP there, never the page's: the worker
  fetches every request the page makes (reCAPTCHA script, profile photos), and the page's
  `connect-src` would block them (2026-12-28 outage: nobody could sign in). A browser only picks up
  new worker headers when the worker's bytes change, so `npm run build` appends
  `WORKER_MARK` (`scripts/mark-service-worker.mjs`); bump it whenever those headers change. `AppInstall` and `AppUpdates` live in `core/pwa`, their UI in `shared/pwa`. Install is
  offered in the drawer, or in the account menu when there is no drawer (never both); the
  footer's option stays off (`INSTALL_OFFER_ENABLED` = false).
  The installed app reopens on its last page (`LastPlaceService` + `resumeGuard` on `''`, README
  "Installable app"): a new page that must never be reopened (a one-time return, a sign-in step)
  goes in `NOT_RESUMED`.
- SEO: public pages are prerendered at build time (`outputMode: "static"`, `@angular/ssr`, no
  hydration) and `Seo` (`core/seo`) sets meta, canonical, `hreflang` (`?lang=es|en|pt` links) and
  Open Graph tags per route and language. Code on public pages runs once in Node at build time:
  guard browser APIs with `isPlatformBrowser` or try/catch. See README "SEO and loading speed".
- Header (`shared/layout/header`): sticky on every page (z-index 9, under the landing's progress
  bar), thinner with a shadow once scrolled; the current section's link gets `aria-current` and a
  sliding underline (`placeIndicator`). Its links: `Inicio` (`/`, Cris 2026-12-07; underlined on
  the landing except over Nosotros/Contacto, scrolls to the top there), `Nosotros` and
  `Contáctanos` (`/#nosotros`, `/#contacto`, landing sections; `LandingSections` in `shared/layout`
  scrolls to them and the landing reports the section on screen so the underline follows the
  scroll), the "Herramientas" link to `/tools` (Cris, 2026-12-07: a public page of cards like the
  academy's, `features/tools/`, with Fondeos for `hasFunding()` or staff and the public calendar;
  underlined on `/tools`, `/calendar` and `/academy/funding`), then Academia (before Herramientas, Cris 2026-12-07) and Admin. Up to
  1080 px (`DRAWER_BREAKPOINT`, staff's six links need it) the links move to a side drawer
  (`HeaderDrawer`, Cris 2026-12-07): a menu button (bars turning into an X) left of the logo opens
  it, the panel springs in from the left over a blurred backdrop and the links follow one by one
  (`animate.enter`/`animate.leave`); it is a modal dialog (focus trapped, Escape, backdrop,
  navigation close it; `html.drawer-open` stops page scroll) and is only rendered while open.
  Visitors keep "Ingresar" in the bar. A new main link goes in both the nav and `drawerLinks`.
  Signed-in users get the notification
  bell between the language picker and the avatar. Eleva Inversiones is out of the header
  for now (Cris, 2026-10-24); `/eleva` and the landing's Eleva section still link to it. The language picker is a flag menu (`shared/language`:
  Mexico = es-419, USA = en-US, Brazil = pt-BR, inline SVG because Windows has no flag emoji).
  Dropdowns use the global `dropdown-in` keyframes; respect `prefers-reduced-motion`.
- Rows of tabs take `appTabSlider` (`shared/tab-slider`, Cris 2026-12-14): a marker slides to the
  picked tab (an underline, or the picked pill with `.pill` and `--tab-pill-bg`/`--tab-pill-shadow`)
  and `tabSliderContent` (a selector in the row's parent) slides the content in from that side.
  Tabs that turn bold when picked carry `[attr.data-label]` with their text, so they keep their
  width. Icons that switch on take `.icon-pop` (or `.icon-pop-in` to pop as they appear), the AI
  spark's pop; both live in `styles.scss`.
- Footer (`shared/layout/footer`): a thin strip in the app shell (`app.html`) on every page with
  the copyright (`© {year} INDAB & crisortizdev`) and "Desarrollado por crisortizdev" linking
  https://crisortiz.github.io; the shell keeps it at the bottom of short pages. Do not add page
  footers with their own copyright (the landing's footer only has links and the disclaimer).
- Social networks: `SOCIAL_LINKS` in `shared/social/social-links.ts` (Instagram @indabacademylp,
  TikTok @indab.academy); `<app-social-links>` shows icons, `[labels]="true"` adds network and
  handle (landing contact section). Landing stats only show figures Cris confirmed; INDAB has no
  recorded courses yet, only study material. Email and WhatsApp are not public yet.
- Card actions in admin lists (forms, evaluations) sit in a three-dot menu at the card's top right:
  `<app-actions-menu>` (`shared/actions-menu`, Cris 2026-10-26) with `MenuAction`s (icon + text,
  `link` for navigation, `danger` for delete), labelled `admin.itemAction(admin.actions, title)`.
  Icons are `<app-icon>` (`shared/icon`, inline SVG paths in `ICONS`); small icon-only buttons
  (question editor) use `.icon-btn` from `shared/icon/_icon-button.scss` with `aria-label` and a
  `data-tip` tooltip.
- Long lists: `CursorPages` (`shared/pager/cursor-pages.ts`) pages a Firestore query with
  cursors and `<app-pager>` shows previous/next; filters go in the query (each equality-filter
  combination needs its index in `firestore.indexes.json`). Lists already in memory use
  `pageOf`/`pageCount`. Filter bars use `shared/pager/_list-filters.scss`. Practice session lists
  use `<app-session-filters>` and `PracticeService.sessionsPage`/`sessionTotals`.
- Phones (Cris checks on an iPhone; UX plan Dec 2026): `styles.scss` keeps every text field and
  select at 16px or more on touch screens and phones (smaller makes iOS Safari zoom in), so don't
  fight it with `!important`. Small text links get a 44px tap area from `.back` / `.tap-target`.
  Tables that don't fit 390px turn into compact cards on phones (grid areas per cell, see
  `practice-sessions.scss` and the profile's `table.recent`), never a hidden sideways scroll.
  Destructive actions on a page header (delete) go in the three-dot menu, not next to everyday
  buttons.
- Formatting: Prettier (`printWidth` 100, single quotes). Run `npx prettier --write` on changed files.

## Adding a module

1. **Model**: add interfaces in `src/app/core/models/<domain>.ts`.
2. **Rules**: add a `match` block in `firestore.rules` (update the data-model comment at the top)
   and tests in `tests/firestore.rules.test.ts` covering allowed and denied cases for
   anonymous, student, enrolled, owner and admin.
3. **Service**: `src/app/features/<name>/<name>.service.ts` (`providedIn: 'root'`) using `FIRESTORE`.
4. **Component(s)** in `src/app/features/<name>/`, replacing the placeholder and its
   `placeholder.scss` import.
5. **Route** in `src/app/app.routes.ts` with `loadComponent`, a `title` key (added to `titles` in
   the three message files) and the right guard. A public page for search engines also gets
   `data: { description: '<key>' } satisfies SeoData` (texts in `seo.descriptions`), a
   `RenderMode.Prerender` entry in `app.routes.server.ts` and its URLs in `public/sitemap.xml`;
   everything else is `noindex` and browser-only.
   Add a header link in `src/app/shared/layout/header.html` if it is a main section.
6. **Indexes**: composite queries need an entry in `firestore.indexes.json`.
7. **Docs**: update the access-model and routes tables in `README.md` and this skill.
8. **Tests**: a `<name>.spec.ts` next to each component and service, and an e2e test in `e2e/` for
   the main user flow (see Testing below).
9. **Verify**: `npm run test:ci`, `npm run test:rules`, `npm run test:e2e`, `npm run build`.
   CI (`.github/workflows/ci.yml`) runs the same on every PR and push and gates every
   deploy on them through the required **Build and test** job, which only gathers the parallel
   jobs `unit`, `build` (build, rules, functions tests) and `e2e` (two shards via `E2E_SHARD`). A
   new test script goes in one of those jobs. E2E tests run `fullyParallel` (one worker) so a shard
   can take any single test: every test must start from `resetEmulators()` in its `beforeEach`.

## Testing

- **Unit** (`src/**/*.spec.ts`, `npm test` / `npm run test:ci`): Vitest + TestBed, jsdom.
  Components: replace `AuthService` (or the feature service) with a `useValue` fake built from
  `signal()`s and drive the DOM. Services: fake the Firebase SDK with
  `vi.mock('firebase/firestore', ...)` and capture `onSnapshot` callbacks
  (see `auth.service.spec.ts`, `admin.service.spec.ts`). `isolate: true` in `angular.json` keeps
  `vi.mock` per file; do not turn it off.
- **Rules** (`tests/firestore.rules.test.ts`, `npm run test:rules`): allowed and denied cases.
- **E2E** (`e2e/*.spec.ts`, `npm run test:e2e`): Playwright drives `ng serve` against the Auth and
  Firestore emulators with the real rules. Each test calls `resetEmulators()` and seeds what it
  needs with `createUser()` / `setDocument()` from `e2e/emulators.ts` (REST, bypasses rules).
  Select by role and Spanish label (`getByRole`, `getByLabel`), not CSS, where possible (tests run
  in the default language unless they switch it).
  `PLAYWRIGHT_CHROMIUM_PATH` lets you use an already installed Chromium (e.g. in cloud sessions,
  `/opt/pw-browsers/chromium`) instead of `npx playwright install`.

Module notes:

- **Landing (`/`)**: public, no Firestore reads needed except published `courses`. Sections for
  the academy, courses and a link to Eleva. Call to action goes to `/register`.
  Testimonials are students' reviews (Cris, 2026-11-06): `reviews/{uid}` (`core/models/review.ts`,
  `features/reviews/`), written in `/profile` (`ReviewPanel`, academy access only) and picked by
  admins at `/admin/reviews` (`features/admin/reviews/`, last `/admin` card, admins only). The
  landing reads the 12 latest picks (index `featured`+`featuredAt`, rules cap the list at 12)
  through `FEATURED_REVIEWS` once a visitor scrolls near them, cached ten minutes per browser
  (that is when the Firestore SDK loads on the landing) and leaves the section out while none is
  picked. An author's edit unpicks the review. `<app-stars>` (`shared/stars`) draws ratings in
  `--color-star`. Specs fake the service with `quietReviews()` (`features/reviews/testing.ts`).
- **Study material (`/academy/material`, built)**: part of the academy, opened from `/academy`;
  Cris does not want it as its own header tab (`/repository` only redirects). `materials/{id}`
  (`core/models/material.ts`, `features/repository/material.service.ts`): title, description, kind
  (video, presentation, document, link), https `url`, free-text `category` (the topic the students'
  page groups by), audience (`all`, or `studentIds` + `mentorshipIds` as forms) and `published`.
  Staff (trainers and admins) manage it at `/admin/material` (`features/admin/material/`).
  Nothing is uploaded: Cris wants $0 and Firebase Storage needs the Blaze plan, so staff paste
  links (YouTube unlisted, Vimeo, Google Drive, Slides, Docs, Canva) and `materialEmbed` turns the
  known ones into an iframe address built from the site's own pattern (never the typed link);
  anything else (a PDF elsewhere, a web page) opens in a new tab. `MaterialFrame` shows it and
  `MaterialThumb` draws the card picture (YouTube's preview or the kind's art). Students read
  with three queries (everyone, by name, by mentorship) like the forms. Ask Cris before
  anything that needs Blaze (Storage uploads). Protection (Cris wants it as safe as possible,
  viewable only in the academy; README "Protecting the study material"): the iframe is
  sandboxed without `allow-popups`/`allow-top-navigation`, full screen is our own (the frame,
  not the player) so `MaterialWatermark` (viewer name + email, moving) stays on, students get no
  link to the original (staff do), and `/admin/material` shows per-site sharing tips. Keep all
  of that when touching `MaterialFrame`.
- **Academy (`/academy`)**: published `courses` and their `lessons`, filtered by
  `enrollment().courses` or full academy access. Shows the pending notice when not enrolled.
  Its home is a grid of illustrated cards, one per section (`cards` in `academy.ts`, inline SVG
  art in `academy.html`); without academy access the same cards show locked. Add a card there
  (and to `academy.cards` in the three message files) for each new academy section.
- **Trading practice (`/academy/practice`, built)**: `features/practice/`. `Replay` (`replay.ts`)
  is the pure bar-by-bar engine (orders, fills, SL/TP, P/L); `ReplayChart` wraps
  lightweight-charts and its draggable price/SL/TP lines (`levelMoved`; the order being set up
  only appears once picked from the "+" menu (`orderAt`) or the order panel is used, and is set up
  on its line (`draftTypeChanged`, `lotsChanged`, `levelAdded`, `draftDiscarded`); fake it in component
  specs, it needs a canvas); `MarketDataService` loads Binance public klines in the browser
  (no key; mock them with `page.route` in e2e); `PracticeService` logs `practiceSessions` and
  their `trades`. Admin review at `/admin/practice` (`features/admin/practice-review/`) and the
  student's "Your sessions" list open a `SessionReview` (`session-review.ts`): it reloads the
  session's candles, draws each filled trade as TradingView's long/short position box
  (`trade-boxes.ts`, `ReplayChart` `positionBoxes`; in a live practice only closed trades get one)
  and steps through them with `TradeNavigator` (previous/next, a list, details), scrolling the
  chart to each (`focusTrade`, once per pick). Cris wants no navigator during a live session,
  only the boxes. Once a replay is over, a dotted line marks where it started (`startTime`). Admins delete a session with its trades (`PracticeService.deleteSession`).
  A reload must never lose a session (Cris, 2026-10-30): the page keeps where the replay is
  (bar, timeframe, speed, hidden dates, the chart's `drawings` model) in `localStorage` on every
  change (`resume.ts`) and in the session's `resume` field (every 15 s while playing, 2 s after
  other changes, at once on pause or `pagehide`). On load it picks up the newest `active`
  session (`PracticeService.activeSessions`): its trades, the bar (the later of the saved one
  and the last trade) and an evaluation's clock from `startedAt`; attempts past their 2-minute
  grace are left alone.
  Only sessions with an entry count (Cris, 2026-11-11): free practice that ends (button, last
  bar, "Cerrar" in the list, or closed as an older open one) without a filled order is deleted
  with its unfilled orders, not finished; the end dialog warns first (`noEntries`). Evaluation
  attempts are always kept. Admins purge old ones with "Depurar sesiones sin entradas" at
  `/admin/practice` (`PracticeService.emptySessions`).
  A session stays open until the student closes it, or until an evaluation's time is up (Cris,
  2026-11-03): leaving the page (or "Salir sin cerrar", `leaveOpen`) only saves `resume`. The
  setup lists open sessions (`openSessions`, Continuar / Cerrar) and keeps only the newest free
  practice open (`staleSessions` closes older ones, Cris 2026-11-03); evaluation cards offer "Continuar evaluación"; the academy home links
  back with a banner. The replay only moves while on screen, so an attempt whose time ran out
  while away is closed by `closeLeft` the next time the practice page loads (positions close
  and orders cancel at the saved bar; the rules let an attempt past its grace only cancel,
  close with `sessionEnd` and finish). Until then lists show it as finished (`shownStatus`).
  Cris wants the trading screen to look and work like TradingView, students to start with 200
  USD and trade lots (100 oz) at 1:200 (Cris, 2026-10-27; was 1:100) with a 50% stop out
  (`replay.ts` constants), and
  timeframes 1m-4h switchable mid-session, starting on 15m. The replay runs on 1m candles
  loaded in chunks; `BarBuilder` (`bars.ts`) builds the chart's bars. TradingView's own
  indicators/drawings are not available to us (Advanced Charts is for public sites only), so
  chart tools (`indicators.ts`, drawings in `ReplayChart`) are built on lightweight-charts.
  Drawings follow pointer events on the DOM (the chart's `subscribeClick` drops a second click
  within 500 ms) and are an SVG overlay, as in TradingView's app (Cris sent a recording): a tap
  or click puts each point, a finger can drag a crosshair and let go, a tap selects a drawing
  (handles reshape it, a drag moves it, a bar recolors or deletes it). The chart's top bar holds
  the timeframes (projected with `chartToolbar`) and a button each for indicators and drawings
  that opens a window (Cris, 2026-12-11, TradingView-style, no side bar): `IndicatorsWindow`
  (search, Favoritos / En el gráfico / Todos / `INDICATOR_CATEGORIES`, star, gear, news switch
  under Todos) and `DrawingsWindow` (search, Favoritos / Todos / `TOOL_GROUPS`, star; a tap picks
  the tool and closes it; "Borrar dibujos" in its footer); full screen on phones with chips.
  Starred ids are `favoriteIndicators` / `favoriteTools` in `users/{uid}/settings/chart` (rules
  list `chartTools()`: add a new drawing tool there too). Starred indicators show under Favoritos in their window
  (no ★ menu in the toolbar, Cris); the first 5 starred tools (`FAV_BAR_SIZE`) a column at the
  chart's top left (`.fav-tools`, below a page's `.quick` Buy/Sell) that drags by its grip, folds
  and can be turned off in the drawings window (`indab.chartFavBar` in localStorage). On touch
  input (`touchInput`) picking a tool shows a crosshair cursor at once: a drag anywhere moves it,
  a tap sets the point there (banner with "1 de N" and a bin), as in TradingView's phone app. Pages pass them as `favoriteIndicators`/`favoriteTools` inputs.
  Indicators (`INDICATORS` in `indicators.ts`, drawn by `ChartIndicators`): EMA 20, 50, 100 and
  200 (Cris asked for 20/50 on 2026-12-11), volume, RSI 14 and, since 2026-11-06 with
  TradingView's defaults, Bollinger Bands, MACD, stochastic, ATR, SuperTrend (one line in two
  colors, BUY/SELL labels) and daily VWAP. INDAB's own ICT tools (2026-12-11, category "Smart
  Money (ICT)", maths in `smart-money.ts`, written from the concepts: LuxAlgo's scripts are CC
  BY-NC-SA, never copy them): sessions/killzones (New York hours with its DST, defaults Asia
  20-00, London 02-05, New York 07-10, editable as `type: 'time'` inputs), classic daily pivots
  (trading day from 17:00 New York), fair value gaps (shrink as filled, ATR minimum) and market
  structure (swings `swingLength` bars each side, HH/HL/LH/LL, BOS/CHoCH on a close), then
  previous day/week/month highs and lows (only when the whole previous period is loaded), order
  blocks (last opposite candle before a BOS/CHoCH's origin, broken by a close through it) and
  liquidity (equal highs/lows within an ATR tolerance, sweeps = wick through + close back). They are
  `OVERLAY_KINDS`: no series, `overlayShapes` turns them into boxes/levels/words that a
  `ChartOverlay` series primitive draws on the candles' canvas. On 2026-12-15 Cris added the ADX
  (DMI, Wilder RMA as TradingView, dotted 25, `adx`) and premium/discount with the OTE
  (`dealingRange`/`oteZone`: the last swing leg stretched to the extreme since, split at 50%,
  OTE 62-79% back from its end). PRISM (Cris, 2026-12-16, after TradingView's "PRISM [JOAT]",
  written from what it shows, never its code; `prism.ts` + `prism-primitive.ts`, defaults = his
  settings): an ATR trailing stop whose multiplier bends with the ATR's percent rank
  (refraction), flips graded by momentum/volume/candle checks into BUY/SELL, SL/TP1-3 of the last
  signal, glow fill and a dashboard drawn top right by `PrismPrimitive`; its dropdown inputs
  (label size, dashboard position, candle coloring) were left out. On 2026-12-16 Cris added `smcStructures` (kind `smc`), like
  TradingView's "SMC Structures and FVG" with its defaults: `smcStructure` (BOS when the trend
  breaks its extreme after a pullback pivot, CHoCH when the protected low/high breaks; body or
  wick), the current structure (protected level to extreme) with five editable Fibonacci levels,
  and `smcGaps` (open FVGs, mitigated when price enters, gone when crossed). Plots may carry a
  `style` (solid/dashed/dotted): only then the config has `styles` and the Style tab a picker.
  `clampInput` keeps as many decimals as the input's step. Every indicator is named on the chart unless its setup's
  `label` is false (Cris, 2026-12-15, "como los dibujos"; checkbox in the Style tab):
  `IndicatorTags` (`indicator-tags.ts`, a series primitive) writes lines' names after their last
  bar on screen (spread so none covers another) and own panes' names at their top left;
  overlays carry their own words (FVG boxes too), which `label: false` strips. Indicators of `pane: 'own'` get a pane each under the
  candles, in menu order; any change of indicators or setups redraws them all. Each one is set
  up from the gear in the menu (`IndicatorSettings`, a modal `<dialog>`: inputs, colors and
  widths, timeframes it is hidden on); `readConfig` makes saved setups safe, and only setups
  that differ from the defaults are kept (`configs` next to `indicators`). lightweight-charts
  joins a line over whitespace points: break a line with a transparent color on the point
  before the gap (a point's color paints the segment to the next). The RSI follows Cris's TradingView settings (2026-10-30): SMA 14 smoothing, dotted
  levels 70/60/50/40/30, red/green shading above 70 and below 30, and divergences
  (`rsiDivergences` = TradingView's built-in RSI "Calculate divergence": RSI pivots 5 bars
  left/right, 6-61 bars apart, price low/high read at the RSI pivot bar, REGULAR only, green Bull /
  red Bear). Cris tried strong/medium/weak/hidden from price swings (#54) and found it too noisy
  (2026-10-30), so do not bring those back without asking. Drawings and labels are re-laid out
  when the price scale is stretched (`followPriceScale`; the library has no event for it). Defaults are RSI only (`DEFAULT_INDICATORS`); a user's own pick and setups are saved
  in `users/{uid}/settings/chart` by `ChartSettingsService` and passed to the chart's
  `indicators` and `indicatorConfigs` inputs by the pages (specs fake it with `quietChartSettings()` from `practice/testing.ts`).
  Placed orders and positions show their size filled in `SIDE_COLORS` (blue buy, red sell) and
  no Buy/Sell text; only the order being set up keeps its Buy/Sell button (Cris, 2026-10-30).
  The drawings menu has TradingView's sections (`TOOL_GROUPS`): trend
  line, ray, extended line, arrow, horizontal line/ray, vertical line, parallel channel (three
  points), rectangle, Fibonacci (Cris's TradingView levels and colors in `FIB_LEVELS`, -1 to 4.236,
  no background, ratio-only labels), Elliott impulse (6 points) and correction (ABC, 4 points)
  waves, plus (2026-12-11) the rest of TradingView's Fibonacci (trend-based extension with
  Cris's levels/colors and prices in `FIB_EXT_LEVELS`, channel, time zones, speed fan,
  trend-based time, circles, spiral, arcs, wedge, pitchfan), Gann (square fixed, square, fan),
  chart patterns (XABCD, Cypher, head and shoulders, ABCD, triangle, three drives) and Elliott
  triangle/double/triple combos. Those figures are pure geometry in `drawing-figures.ts`
  (`figureOf` returns lines, curves, areas, texts and hit segments; labels that would cover
  another are left out) drawn by one generic block of the template; add a new figure tool there),
  long/short position (entry, target, stop with risk/reward), price range and fixed range
  volume profile (FRVP, `volume-profile.ts`: TradingView's inputs and style in `profile`, saved
  only where they differ from its defaults; candles carry Binance's or cTrader's tick `volume`;
  the page's `profileBars` loader gives lower-timeframe bars, cTrader's in Operar and the replay's
  minutes in Práctica, read once per range after a debounce); `POINTS` says how many points each takes and `build` turns them into a drawing.
  Cris chose to grow this with FX Replay's best ideas rather than clone it: session
  stats (`stats.ts`, `SessionStatsPanel`), rectangle/Fibonacci, picking the start date.
  Stats include risk (B1): % of the balance at entry risked to the stop loss the trade was
  placed with (`initialStopLoss`, set once; `riskStop` falls back to `stopLoss` for old
  trades), planned R:R, trades without stop loss and stop out. Evaluation results show them per
  attempt (`EvaluationStanding.stats`, "Métricas de riesgo" view).
  Gold is Binance Futures' XAUUSDT perpetual (PAXGUSDT, a thin token, looked nothing like the
  market and is kept only for old sessions); `MarketDataService` drops bars while spot gold is
  closed and empty minutes (`goldHours`), paging until it has the requested count, and
  `loadHistory` reads backwards from the replay start. Candles use TradingView's colors.
  Economic news (Cris, 2026-11-08, README "News on the practice chart"): INDAB's own calendar,
  NO third-party feed (Cris rejected Finance Calendar). One `marketNews/{id}` per release, kept at
  `/admin/news`; "Cargar fechas oficiales" adds `official-schedule.ts` (official US dates, fixed
  ids, only the missing ones). Icons on the time axis per bar (`news-marks.ts`), a card with the
  releases (actual only once the replay reaches them). `NewsMode` via `newsModeFor`: hidden dates
  = `reveal` (impact only until the replay reaches the release, then name and figures, never the
  date); evaluations pick `reveal` | `impact` | `off` (`Evaluation.news`). Pages read it with
  `NewsService.feed`; specs get a quiet one from `quietChartSettings()` (`newsEvents`).
  Live trading (Cris, 2026-11-11, README "Live trading"): free practice in mode "En vivo" runs on
  Binance's kline WebSocket (`LiveFeed`, `live-feed.ts`, URL under `/market/ws/`), not a replay.
  The session has `live: true` and `replayStart` = the minute it started; the page's
  `replayStart` is then the chart anchor (`chartAnchor`, the 4-hour bar of the minute shown) so
  history and built bars line up. `Replay.tick` updates the forming minute in place (settling on
  the move since the last update only) and `BarBuilder` rebuilds a bar whose last minute was
  replaced. No transport (`clockDriven`), dates shown, refused while `goldClosed`. Resuming or
  closing a live session loads the minutes since it was left (`loadMinutesSince`) and settles
  them, as a broker would; a reconnect fetches what the stream missed (`catchUpMinutes`).
  `resume` of a live session is saved to Firestore only on leaving or on changes other than the
  minute (write quota). Mock the stream in e2e with `page.routeWebSocket`.
  Cris wants exactly XAU/USD, USD/JPY and NASDAQ: only gold (XAUUSDT) is live, the others
  wait for a data source licensed for display to students. Never bundle or serve data whose
  license is personal use only (e.g. Dukascopy). A new timeframe must also be added to the
  `interval` list in `firestore.rules`.
- **Evaluations and ranking (built)**: `evaluations/{id}` (`core/models/evaluation.ts`,
  `features/evaluations/evaluation.service.ts`) are set up at `/admin/evaluations`
  (`features/admin/evaluations/`). Students see theirs above the practice setup and take each
  once; the attempt is a practice session with id `{evaluationId}_{uid}`, `evaluationId` and
  `durationMinutes`, and the page counts down and finishes it; free sessions store
  `evaluationId: null`. `/academy/ranking` (`features/ranking/`, ranking maths in
  `standings.ts`) ranks only evaluations, by attempt P/L: Cris does not want free practice
  ranked, so free sessions stay private to the student and staff. Students see an evaluation's ranking
  only after staff publish it. P/L is client-computed: not a trusted grade.
  Fairness (Cris, 2026-11-03): an evaluation with a `pace` (market minutes per real minute: 60
  default, 900 or 1, picked by staff) runs **by the clock** (`live.ts`): the replay shows
  `liveMinutes(now - startedAt)` candles, with no play, step or speed, so every tab or device
  shows the same candle and nobody can scout ahead. Clocks use Binance's server time
  (`ServerClock`), not the device's. Opening a session in another tab of the browser makes the
  old tab let go (`SessionTabs`, BroadcastChannel). Students see an attempt without dates
  (finish screen, reviews) until the evaluation's window closes (`datesLocked`). Older
  evaluations without `pace` keep the free speed.
  Adjustments (A6): in an evaluation's results, staff give an open attempt extra minutes
  (`extraMinutes`, counted from now or the deadline, whichever is later) or restart an attempt
  (deletes the session and trades so the student can take it again). Both need a reason and
  are logged in `evaluations/{id}/adjustments` (a restart also drops the attempt's rubric); the student's page watches its session
  (`PracticeService.watchSession`) to extend the countdown or leave a deleted attempt.
  Mentor rubric (B3): staff rate each attempt 1-5 on `RUBRIC_CRITERIA` (plan, risk, stops,
  context, discipline) from the results menu (`RubricForm`), stored at
  `evaluations/{id}/rubrics/{uid}`; the student sees theirs on `/academy/ranking` once published.
  INDAB score (Cris 2026-11-11, replaces the 40/30/30 of 2026-11-03): `ranking/score.ts`,
  25% result in R (sum of P/L over USD risked to the farther of first/last stop; no stop = 15%
  of balance; 0 R = 50 pts, ±5 R = 100/0), 25% risk control (100 less 20 per trade without SL,
  5 per 1% over 15% risk on EACH trade (Cris), 5 per 1% over 15% open at once, 2 per 1% drawdown over 10%;
  stop out = 0), 15% discipline (`ranking/discipline.ts`: removed/widened SL, martingale,
  averaging down, revenge within 15 market min, hedging, left open at the end, no TP; +5 per
  break-even stop; shown per trade in `SessionStatsPanel`), 25% rubric ((avg - 1) / 4) and 10%
  journal (share of closed trades whose `journal` has 10+ characters). Trade journal: the
  `TradeJournal` panel under the practice trades; each order's `journal` (≤ 280) can be written
  or fixed until the session ends, even once closed (Cris); shown in `TradeNavigator`. Rubric
  criteria since 2026-11-11: plan, context, management, emotions, journal (older rubrics keep
  risk/stops/discipline and are shown and averaged as saved; `rubricCriteria`). Verdict (flexible, Cris
  2026-11-11): only a stop out fails whatever the score (score and details kept); losing 40%
  of the start costs 40 risk points and a removed SL costs discipline on that trade; fewer than 1 closed (Cris: at least 1)
  trades = unrated; else pass at the evaluation's `passingScore` (staff set it, 0-100, missing =
  70, `passingScoreOf`). Standings rank passed, failed, unrated, each by score.
  Students cannot read trades or rubrics, so staff browsers save each score (with `verdict`
  and `failedBy`) to `evaluations/{id}/grades/{uid}` when they open the results
  (`syncGrades`), and `/academy/ranking` reads those; older grades show their score only.
  Before an attempt starts, `EvaluationBriefing` (modal, "Leí las instrucciones" required)
  explains time, pace, account, leaving, the end and the grading; the countdown warns at 5 and
  1 minutes left (`TIME_WARNINGS`). Lines of placed orders/positions moved on the chart wait
  for a ✓ next to their size (↺ undoes; `levelsMoved` saves them together), as in TradingView.
  They can also be edited from the order panel (Cris, 2026-11-11): "Editar" on a row of
  Positions/Orders loads it into the ticket (`startEdit`, `editing`), which then shows "Guardar
  cambios"/"Descartar cambios" instead of Buy/Sell and puts the ticket back afterwards; a pending
  order changes price, lots (`TradeLevels.lots`, margin checked with its own reserve freed;
  rules allow `quantity` on pending only) and SL/TP, an open position only SL/TP. The edit ends
  by itself if the order fills or the trade closes meanwhile (`editEnded`).
- **Evaluation forms (built)**: questionnaires, separate from chart evaluations.
  `core/models/exam.ts` (types, `suggestScore`, `bestGrade`, `attemptDeadline`),
  `features/exams/exam.service.ts`; staff build them at `/admin/forms`
  (`features/admin/exams/`, editor maths in `exam-form.ts`) and grade at `/admin/forms/:id`
  (`exam-results.ts`); students take them at `/academy/exams` (`features/exams/`, list state in
  `exam-status.ts`). Answer keys live apart in `examKeys` so students can read the questions.
  Grading runs in the staff browser ($0, no functions). An attempt in progress opens again by
  itself after a reload, on the same question; answers not yet saved are kept in `localStorage`
  (`AttemptDraft` in `exam-take.ts`) and saved then. The best attempt counts. "Duplicar"
  (`cloneForm`) opens the editor with a copy (questions, key, points, settings) as a new draft with
  no students, to give the same test to others; practice evaluations have the same action
  (`clone`, keeps the exact `replayStart`). Not built yet:
  CSV export, extra attempts per student, shuffled questions.
- **Mentorships (built)**: the "groups" of students. `mentorships/{id}` (`core/models/mentorship.ts`:
  `audienceIds`, `membersOf`; `features/mentorships/mentorship.service.ts`), managed by admins at
  `/admin/mentorships` (`features/admin/mentorships/`; trainers read-only). Membership is
  `users/{uid}.mentorshipIds`, set from `/admin/users` (chips + "+ Agregar"). Forms and practice
  evaluations store `mentorshipIds` beside `studentIds` and use `<app-audience-picker>`
  (`features/admin/audience/`); students load theirs with an extra `array-contains-any` query
  (`assignedTo(uid, profile.mentorshipIds)`). Staff lists filter with `<app-mentorship-filter>`;
  the practice review sends `uids` (`uid in`, 30 at most). Anything new that is assigned to
  students should accept mentorships too.
- **Mentor notes and notifications (built)**: `core/models/mentor-note.ts`,
  `core/models/notification.ts` (types, `notificationLink`, `followedSubjects`).
  `<app-mentor-notes [target]>` (`features/notes/`, `MentorNotesService`) sits in `SessionReview`
  (practice and evaluation attempts), the grading panel of `/admin/forms/:id` (outside its form)
  and under each attempt in `/academy/exams/:id`; pass it a stable target (a `computed`), or it
  reloads. Admins write on anyone's work, trainers on students of the mentorships they lead
  (`access()` finds the shared one). A note and its notification are one batch. The bell
  (`features/notifications/notification-bell.ts`) is `@defer`red in the header once the profile is
  loaded, so its Firestore code stays out of the main bundle. Spark plan, no functions: senders
  write into `users/{uid}/notifications` from the browser (`NotificationService.notifyStudents`
  for `assigned`/`results`, `notifyActivity` for a student's finished practice, evaluation or
  handed-in form), each id names the event so it goes once, and a repeat is refused and skipped.
  Staff choose what they follow in `/profile` (`NotificationSettingsPanel`); nothing by default
  (Cris, 2026-10-27: no spam for mentors and admins). `saveSettings` mirrors it into
  `follows/.../followers/{uid}`, which students read to find recipients. Deep links:
  `/academy/practice/sessions/:id` (`SessionPage`) and `/admin/forms/:id?submission=`. Specs fake
  both services with `quietNotifications()` (`features/notifications/testing.ts`). A new kind of
  notification needs its case in the rules' `notifications` match, a text in
  `notifications.text` and a link in `notificationLink`.
- **Mentor dashboard (`/admin/mentor`, built)**: `features/admin/mentor-dashboard/` (maths in
  `dashboard.ts`, reads in `MentorDashboardService`), `staffGuard`, first card on `/admin`.
  Trainers see the mentorships they lead (`mentorIds`), admins all. Per student it runs
  aggregation queries (sessions count + `sum('pnl')` since the period start; closed trades and
  winners via the staff-only `collectionGroup('trades')` rule and two composite indexes), never
  reading every session or trade. Forms/evaluations: only published ones given to the members
  whose window touched the period. Links: `/admin/practice?student=uid`, `/admin/forms/:id`,
  `/admin/evaluations?results=id`.
- **Economic calendar (`/calendar`, public, built)**: `features/calendar/`, prerendered, opened from
  the `/tools` page (back link there); `/academy/calendar` redirects to it (no academy card since
  2026-12-07). TradingView's free
  calendar widget (`widget.ts` builds its settings: locale, economies, impact); impact is picked
  with ForexFactory-style folders (red high, orange medium, yellow low; Cris 2026-10-26) and a
  legend maps them to the widget's bars, which are inside TradingView's iframe and cannot be
  restyled. The page rebuilds
  the embed when a filter or the language changes, keeps TradingView's credit link, and adds a
  translated guide to the news that moves gold, USD/JPY and the NASDAQ. Cris wants it free for
  life: no paid API, key or server function. E2e tests stub the widget script with `page.route`.
- **Eleva (`/eleva`, investor area)**: the public page stays unguarded. Investor data lives in
  `investors/{uid}` and subcollections (e.g. `investors/{uid}/statements/{month}`), admin-written,
  owner-read. Financial figures are never computed or written by the client.
- **Funded accounts (`/academy/funding`, built)**: `features/funding/`, model
  `core/models/funding.ts`. Each account is one document `users/{uid}/fundingAccounts/{id}` with
  its days in a `days` map keyed `YYYY-MM-DD` (one read per account; `FundingService` reads once,
  no listeners, and writes a day with `updateDoc` on `days.<date>`). All maths are pure functions in
  `funding-metrics.ts` (monthly goal on the month's starting balance, trading days Monday to
  Friday, daily loss and drawdown meters, trailing floors capped at the size); dates are calendar
  days in the user's zone (`dateIn`) and are shown with `localDate` in 'UTC' through `dayDate`.
  Admins turn it on per user in `/admin/users` (`AdminService.setFunding`; `setAcademyAccess`
  keeps `funding`); admins always have it (Cris, 2026-12-04). It is opened from the `/tools`
  page (card shown only to `hasFunding()` or staff), not an academy card (Cris, 2026-12-07). Sharing is per person (Cris, 2026-12-07): `sharedWith`
  uids of mentors and admins picked in `ShareDialog` (list from the `fundingMentors` function);
  staff, admins included, read only accounts shared with them through a collection-group
  `array-contains` query (`fieldOverrides` in `firestore.indexes.json`). UI pieces: `GoalBand` (black band with
  the ring), `BalanceChart` (plain SVG), `MonthDays` (calendar and day list), `AccountInsights`
  (risk meters, history), `AccountForm` (dialog), `SourcesPanel` (capital sources: investors
  with a fixed monthly % on their capital or a % of their share of the profit, maths in
  `funding-sources.ts`; Cris chose both modes per investor, 2026-12-07). Reinvesting and the cushion (Cris,
  2026-12-26, both on by default from `DEFAULT_CARRY_FROM` = 2026-12): an investor's return left
  unpaid when a month closes joins their capital (`reinvest`, `reinvestFrom` on the source;
  `capitalAt` walks the months, `MonthSplit.reinvested`/`atClose`), and what the trader kept beyond
  the returns and did not take out carries into the next month (`carryCushion`, `carryFrom` on the
  account; `monthCarry`): it covers what the investors are owed and never counts toward the
  trader's monthly goal, which is already measured on the balance the month starts with (Cris,
  2026-12-26, corrected the same day after 1.5.118 counted it). Money taken
  out during a month comes off its cushion at once; the cushion is always used, never asked
  about (Cris, 2026-12-26). Turning either switch on in `AccountForm` starts it from that
  month, so closed months keep their numbers. Goal lines on the balance chart (Cris,
  2026-12-08): `goalLines` on the account (max 8, owner edits in `GoalLinesDialog`, maths in
  `goal-lines.ts`): an investor's return (profit the month needs so they earn that amount), a
  monthly % on the month's start, or a fixed balance; monthly ones show in the month view only;
  colors are the `--color-goal-1..6` tokens. Which active accounts the month band on
  `/academy/funding` sums (Cris, 2026-12-15): the band's three-dot `GoalAccountsMenu`; an unticked
  account (a demo, say) gets `inMonthGoal: false` (ticked again deletes the field), so no extra
  read; the push notices stay per account. The cards there are reordered by drag and drop (Cris,
  2026-12-15): `shared/sortable` (`appSortable` on the list, `data-sort-item`/`data-sort-handle`,
  pointer events so touch works, arrow keys on the grip); `FundingService.reorder` writes `position`
  (0..99) only on the accounts that moved, in one batch, and `mine()` sorts by it (`byPosition`). Optional read-only Pepperstone sync
  (`BrokerPanel`, `BrokerCallback`, `BrokerLinkService` -> broker Cloud Functions; cTrader scope
  `accounts` only, NEVER `trading`): the server writes `days` and the `broker` field, keeping notes;
  manual entry stays. The new-account form can start "Desde cTrader" (`brokerPreview`, then
  `brokerAttach` with `setup: true` sets `size`/`startDate` from cTrader, up to 366 days back).
  Tokens only in server-only `brokerTokens/{uid}`. e2e uses the pretend cTrader (`CTRADER_FAKE=1`,
  `scripts/functions-emulator-env.mjs`). Day summary (Cris, 2026-12-15): the sync also writes
  `days.<date>.trades` (`dayTrades` in `functions/src/ctrader/balances.ts`: counts, gross, costs,
  best/worst, top 5 symbols from `SymbolsListReq`, best effort) and `broker.tradesSince`; the first
  sync after that backfills up to 366 days. The eye on each logged calendar day opens
  `DaySummaryDialog`; `cleanDay` keeps `trades` when the owner fixes a day. Live equity (Cris,
  2026-12-15): `brokerEquity` (read-only, nothing stored, 30 s server cache) polled every minute
  by `AccountPage` while visible; with open positions `withLive` judges the daily loss and
  drawdown on balance plus floating; owner's switch on the risk panel, kept in `localStorage`.
  Fondeos in real time (Cris, 2026-12-29, `liveFunding` flag, default superadmin only, README
  "Fondeos in real time"): `FundingStream` (provided by `Funding` and `AccountPage`) follows the
  connected active accounts on screen through the stream server (`functions/src/stream/funding.ts`)
  about once a second and replaces the minute polling; `LiveAccounts` (list total + rows, manual
  accounts "Sin tiempo real"), `LiveNow` (balance now, positions), `BalanceChart` `now` (dashed
  "Ahora" point, month view) and `SourcesPanel` `floating` ("Si cierras ahora", never mixed with
  the closed split). With it on, the page syncs on open and when a trade closes (`f-closed`); the
  sync button stays (Cris).
  Money moves on connected accounts (Cris, 2026-12-15): the sync keeps each cTrader deposit or
  withdrawal (`CashFlowHistoryListReq` types 0/1 only) as `days.<date>.flows` (up to
  `MAX_DAY_FLOWS`, the opening deposit marked `opening`), and `fitMoves` drops typed moves cTrader
  never saw. The day log shows one locked card per flow (`brokerRows`): the owner only picks its
  category and investor, never the amount, also from "Días registrados". A move with `opening`
  categorizes the size (whose capital it is) and never counts as a deposit or as capital added.
  Manual accounts type moves as before; the day list and summary show each move's category
  (`dayMoveLabels`). On connected accounts (Cris, 2026-12-16) the side panel only reads the day
  (date as title, balance as text, no fields; it starts on the newest synced day) with an "Editar
  el día" button; tapping a calendar day opens `DaySummaryDialog` read-only (trades, movements as
  text, "Nota del día:" with the note quoted in italics), so the owner gets no calendar eye there.
  Its `edit` mode (the dialog's "Editar el día", the "Días registrados" pencil or the side button)
  edits the movements' categories and the note, saved together (`save` output). `broker.flowsSince` marks the first day with flows, and an
  account synced before it gets them added once on its next sync. The balance chart writes each
  dashed line's value at its right end (`spreadValues` keeps close ones apart).
- **Preguntar a la IA (2026-12-11)**: only on the Operar chart (`ReplayChart` `[ai]="true"`;
  never the practice, Cris). `chartAsk` (`functions/src/ai*`) gets the range's bars, adds
  indicators and INDAB's own `marketNews`, asks Gemini's free tier, then Groq's; keys
  `GEMINI_API_KEY` (AI Studio project WITHOUT billing) and `GROQ_API_KEY`; daily limit
  (1000 a day shared among users with Operar, 5 to 50 each; admins 60) in `aiUsage/{uid}`; history of the last 25 in `users/{uid}/aiQuestions`; `AI_FAKE=1` in the emulator. See README "Preguntar a la IA".
  "Mi estrategia" (2026-12-12, README "Mi estrategia"): sources in `users/{uid}/strategySources`
  (+ INDAB's `strategySources`), `StrategyWindow` in `features/strategy/`, `strategyDigest`
  callable; `chartAsk` answers JSON (review, checklist, verdict, suggested drawings, citations;
  `functions/src/ai/strategy.ts`). Suggestions are dashed purple shapes with ids <= -100 in
  `ReplayChart` (`aiSuggestions`, never saved until kept).
- **Operar (`/academy/trade`, built 2026-12)**: `features/trade/` trades the user's own cTrader
  account through the single `trade` callable (`functions/src/trading*`), reusing `ReplayChart`
  (trades mapped from positions/orders with ids `p{id}`/`o{id}`, the ticket as its `draft`) and the
  practice's `trading-panel.scss`. Chart types (Cris 2026-12-11, Operar only: `[chartTypes]`
  on `ReplayChart`, `chart-types.ts`, saved as `chartType`) draw over the transparent candle
  series, which keeps the price lines and scale. Demo and live for everyone with `enrollments.trading`
  (Cris, 2026-12-15; live was admins only in the pilot); live orders/closes confirm with `ConfirmDialog`. One-click trading ("Un toque", Cris 2026-12-16): off by default and kept in `localStorage` (`indab.trade.oneClick`); the chart's Sell/Buy and lots show only while it is on, and then send without asking, as does the Buy/Sell button on the label of an order set up on the chart (`draftSubmitted`). Never trade accounts that
  are not the user's own (Pepperstone/ASFI, see README). See README "Operar".
  Partial take profits (Cris, 2026-12-21, README "Operar"): an order with 2 to 4 TP is that many
  cTrader orders tied by the comment `INDAB TP k/N #id` (`group` on positions/orders,
  `OrderInput.parts`); `PracticeTrade.tpPart` makes the chart draw them as one order.
  Folding panel (Alejandro Peredo via Cris, 2026-12-16): on a computer (`min-width: 801px` and
  `hover: hover`) the toolbar's last button (`chartToolbarEnd` slot of `ReplayChart`) folds the
  ticket into a 32 px strip ("Orden") that opens it again (`trade-panel.scss`); the choice is kept
  in `localStorage` (`indab.trade.ticketCollapsed`). An edit, the chart's "+" or the AI open it
  without changing the kept choice. Phones and tablets keep the ticket and its sheet.
- **Account setup and sessions (built)**: registration asks for the birth date (required) and
  WhatsApp (optional, stored as `+digits`); validators and helpers in `shared/personal-details`
  (each form shows the fields itself so its styles apply). `AuthService` sends the confirmation
  email and `checkEmailVerified()` reloads the user and refreshes the ID token (the rules read the
  flag from it). `core/auth/session-tracker.ts` (lazy, with Firestore) records each browser in
  `users/{uid}/sessions` (id kept in `localStorage`), signs it out when it sees `revoked`
  (`/login?ended=1`) and deletes it on sign-out; `/profile` lists them (`SessionsService`).
  Revoking only asks that browser to sign out: Cris wants $0, so no Admin SDK token revocation.
- **Profile (`/profile`, built)**: `features/profile/`, opened from the avatar menu in the header
  (`shared/layout/header`, avatar in `shared/avatar`). The photo is resized in the browser
  (`resizeImage`, 192 px JPEG) and stored inline as `users/{uid}.photoURL`, so no Cloud Storage
  bucket (Blaze plan) is needed; the header falls back to the Google photo, then initials.
  `ProfileService` links an email/password credential for Google-only users (re-asking Google on
  `auth/requires-recent-login`) and changes passwords after reauthentication. The practice P/L
  summary reads the latest 50 `practiceSessions`. Linking from Google is unit-tested only: the
  emulator's Google window needs internet.
- **Admin (`/admin`, built)**: `features/admin/`. `/admin` is only the section cards; each tool
  has its own page. User management is `/admin/users` (`features/admin/users/`, `staffGuard`): admins see
  everyone; trainers (Cris, 2026-11-09) see only students (card "Estudiantes", no role column)
  and can grant academy access (never revoke) and set mentorships;
  mentorships are `/admin/mentorships` (`staffGuard`, writes for admins only).
  `AdminService` is provided by the `AdminUsers`
  component (live `users` + `enrollments` listeners that stop on leave); search/filter is
  client-side in `admin-users.ts` (fine for hundreds of users; move to a paged query if it grows).
  Admins change roles (rules block changing their own) and toggle `enrollments/{uid}.academy`.
  `/admin` opens with illustrated section cards (`admin-home.scss`, shared card styles in
  `shared/section-cards/_section-cards.scss`, also used by `/academy`). Trainers open `/admin`
  too but only see the cards for forms, evaluations and the practice review (`AdminService`
  opens no listeners for them).
  New admin tools (courses, materials, investors) get their own `/admin/<tool>` page and a card
  (`cards` in `admin.ts`, `admin.cards` in the three message files).
  Any admin UI must still rely on rules (`isAdmin()`); never trust a client flag.
- **Superadmin panel (`/superadmin`, Cris 2026-12-11)**: technical tools only the superadmin sees
  (`features/superadmin/`): the server check (`ServerCheck`, moved out of `/admin`), feature flags
  (`/superadmin/features`), the app error log (`/superadmin/errors`), the "Operar" order log
  (`/superadmin/trade-log`) and a link to Google Cloud's Logs Explorer. New technical or debugging
  tools go here, not on `/admin`. See README "Superadmin panel".
- **Feature flags**: a feature still in development gets a key in `FEATURE_KEYS`
  (`core/models/feature-flags.ts`) with texts in `featureFlags.items` (three languages), then
  `featureGuard('<key>')` on its routes (after the access guard; tools pass `'/tools'` as fallback)
  and `inject(FeatureFlags).shown('<key>')` where its cards or buttons appear. Specs provide
  `quietFeatureFlags()` (`core/features/testing.ts`). Admins see everything except `superadmin`
  mode (Cris, 2026-12-12); each feature's `testers` (up to 30 uids, picked on the page) see it
  whatever its mode. A new key also goes in `testerLists` of `firestore.rules`. Hiding is UI
  only. Never flag public pages (they would load Firestore for every visitor).
- **Error log**: uncaught errors and failed Cloud Function calls of signed-in people go to
  `appErrors` through `ErrorReporter` (`core/errors`); don't log expected answers (validation,
  permission) there. Code that catches an unexpected error and wants it logged can call
  `inject(ErrorReporter).report(error)`.

## Seasonal themes

Festive dates and the user's birthday (Cris, 2026-12-29), on by date only, no switch:

- Dates in `core/season/season.ts` (`SEASON_KEYS`, `RULES`, movable ones computed; the Chinese New
  Year table ends in 2036). `SeasonService` gives `seasons()` (up to two shown together, birthday
  first), `greeting()` and `celebrate()`; `?season=<key>[,<key>]|off` previews a tab.
- Art in `shared/season/season-art.ts`: per key the loader pieces around the logo, the garland
  (Fondeos) and the pieces the animation throws. Greetings and fun facts in `season.greetings` /
  `season.facts` of the messages; the animation's gold letters in `season.titles` (kicker, big
  word, second line) + `season.signature` ("te desea" INDAB).
- The animation (`SeasonCelebration`, played by the header's mark, the drawer's button and a
  notice) draws on a canvas with `shared/season/season-scene.ts`, lazy-loaded on the first tap:
  each date's scene in `SCENES` (flag, hearts, bats, snow, spiral, cake, countdown, bull and bear,
  or a big piece with rays). Its fonts (Playfair Display, Cinzel, OFL) are self-hosted in
  `public/fonts/` and fetched only then. Reduced motion shows the greeting still.
- `SeasonLights`: twinkling bulbs with the date's pennants and flags (or pieces) swinging between
  them, at the header's bottom edge and under the drawer's logo; bigger from 900 px.
- Notices: `priceAlertsCheck` runs `functions/src/season` just after midnight in La Paz (bell entry
  `season_<key>_<date>` + push topic `seasons`); tapping opens `/?celebrate=1`, which plays the
  animation. Server dates and texts copy the app's: a new date goes in both, with its fact checked.

## Legal texts

Risk notice, terms and privacy note (Cris, 2026-12-15; README "Legal texts"): texts in
`features/legal/legal-texts.ts` (es, en, pt, same shape, checked by `legal.spec.ts`), public at
`/legal`, accepted on `/account-setup`. Changing any text means a new `LEGAL_VERSION` in
`core/legal/legal.ts` (everyone accepts again) and the `updated` line. Keep the privacy note true
when a feature stores or sends new personal data.

## Versions

The app is versioned by milestone (Cris, 2026-12-10): v0.x were the build-up phases, v1.0 the first
generation of real students (PR #63). The version shows in the footer, linked to `/changelog`
("Novedades"); the data is `src/app/core/version/version.ts`, the history `CHANGELOG.md`.

- Every PR bumps the patch before it merges:
  `npm run version:bump -- patch --pr <n> --note "<what changed>"` (use the PR's number).
- A PR that starts a new milestone (Cris decides) bumps the minor instead:
  `npm run version:bump -- minor --pr <n> --name "<milestone>"`, then add the milestone summary to
  `changelog.items` in all three `messages/*.ts` (`version.spec.ts` fails until you do) and in
  `CHANGELOG.md`.
- Label the PR with its milestone (`v1.5`, ...). The "Releases" workflow runs on every push to
  main and creates the missing tags and releases (`scripts/release-tags.mjs`): `vX.Y.Z` for the
  current version (latest) and `vX.Y.0` for closed milestones. GITHUB_TOKEN can't tag an older
  commit with no ref whose workflow files differ; the run then warns and prints the `git tag`
  commands to push by hand once.
- Two open PRs that both bump will conflict on the version lines; re-run the bump on the later one
  after the first merges.

## Do not

- Commit service account keys, `.env` files or emulator exports.
- Loosen a rule without a failing-then-passing test.
- Switch the dev environment off the emulators in a commit.
- Deploy rules or hosting without Cris asking for it.
