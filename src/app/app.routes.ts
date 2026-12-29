import { Routes } from '@angular/router';
import {
  adminGuard,
  authGuard,
  enrolledGuard,
  fundingGuard,
  tradingGuard,
  guestGuard,
  preloadFirestore,
  setupGuard,
  staffGuard,
  superAdminGuard,
} from './core/auth/auth.guards';
import { featureFlagsReady, featureGuard } from './core/features/feature.guard';
import { resumeGuard } from './core/pwa/last-place';
import { SeoData } from './core/seo/seo.service';

// Titles are keys of `Messages['titles']`, translated by `I18nTitleStrategy`. Public pages for
// search engines carry `SeoData` (and are prerendered, see `app.routes.server.ts`); the rest are
// marked noindex.
export const routes: Routes = [
  // Public
  {
    path: '',
    pathMatch: 'full',
    title: 'landing',
    data: { description: 'landing' } satisfies SeoData,
    // The installed app reopens where it was left (`LastPlaceService`).
    canActivate: [resumeGuard],
    loadComponent: () => import('./features/landing/landing').then((m) => m.Landing),
  },
  {
    path: 'eleva',
    title: 'eleva',
    data: { description: 'eleva' } satisfies SeoData,
    loadComponent: () => import('./features/eleva/eleva').then((m) => m.Eleva),
  },
  {
    path: 'calendar',
    title: 'calendar',
    data: { description: 'calendar' } satisfies SeoData,
    loadComponent: () => import('./features/calendar/calendar').then((m) => m.Calendar),
  },
  {
    path: 'login',
    title: 'login',
    data: { description: 'login' } satisfies SeoData,
    canActivate: [guestGuard, preloadFirestore],
    loadComponent: () => import('./features/auth/login/login').then((m) => m.Login),
  },
  {
    path: 'register',
    title: 'register',
    data: { description: 'register' } satisfies SeoData,
    canActivate: [guestGuard, preloadFirestore],
    loadComponent: () => import('./features/auth/register/register').then((m) => m.Register),
  },

  // Signed-in users
  {
    // Confirming the email and the details asked at registration; the other guards send here.
    path: 'account-setup',
    title: 'accountSetup',
    canActivate: [setupGuard],
    loadComponent: () =>
      import('./features/account-setup/account-setup').then((m) => m.AccountSetup),
  },
  {
    path: 'academy',
    title: 'academy',
    canActivate: [authGuard, featureFlagsReady],
    loadComponent: () => import('./features/academy/academy').then((m) => m.Academy),
  },
  {
    // What's new: the app's milestones, linked from the version in the footer. Public.
    path: 'changelog',
    title: 'changelog',
    loadComponent: () => import('./features/changelog/changelog').then((m) => m.Changelog),
  },
  {
    // Risk notice, terms of use and privacy note (Cris, 2026-12-15). Public, linked from the
    // footer; signed-in users accept them on /account-setup (see `LEGAL_VERSION`).
    path: 'legal',
    title: 'legal',
    loadComponent: () => import('./features/legal/legal').then((m) => m.Legal),
  },
  {
    // Tools home (Cris, 2026-12-07): funded accounts and the public calendar as cards. Public, so
    // visitors find the calendar; the funded accounts card shows only to who may open it.
    path: 'tools',
    title: 'tools',
    loadComponent: () => import('./features/tools/tools').then((m) => m.Tools),
  },
  {
    // INDAB Bot (Cris, 2026-12-28): each person's own bot, for whoever the `bot` flag lets in
    // (superadmin only by default) and who has Operar; the rules check the flag too.
    path: 'tools/bot',
    title: 'copier',
    canActivate: [tradingGuard, featureGuard('bot', '/tools')],
    loadComponent: () => import('./features/copier/copier').then((m) => m.Copier),
  },
  {
    // The calendar left the academy for the tools page (2026-12-07); old links still work.
    path: 'academy/calendar',
    redirectTo: '/calendar',
  },
  {
    path: 'profile',
    title: 'profile',
    canActivate: [authGuard, featureFlagsReady],
    loadComponent: () => import('./features/profile/profile').then((m) => m.Profile),
  },

  // Enrolled users only
  {
    path: 'academy/practice',
    title: 'practice',
    canActivate: [enrolledGuard, featureGuard('practice')],
    loadComponent: () => import('./features/practice/practice').then((m) => m.Practice),
  },
  {
    // One session or evaluation attempt, for its student or staff (notifications link here).
    path: 'academy/practice/sessions/:id',
    title: 'practiceSession',
    canActivate: [enrolledGuard],
    loadComponent: () => import('./features/practice/session-page').then((m) => m.SessionPage),
  },
  {
    path: 'academy/ranking',
    title: 'ranking',
    canActivate: [enrolledGuard, featureGuard('ranking')],
    loadComponent: () => import('./features/ranking/ranking').then((m) => m.Ranking),
  },
  {
    // Funded accounts ("fondeos"): users an admin turned it on for, admins and trainers.
    path: 'academy/funding',
    title: 'funding',
    canActivate: [fundingGuard, featureGuard('funding', '/tools')],
    loadComponent: () => import('./features/funding/funding').then((m) => m.Funding),
  },
  {
    // cTrader sends users back here after they grant read-only access (Pepperstone sync).
    path: 'academy/funding/broker',
    title: 'funding',
    canActivate: [fundingGuard, featureGuard('funding', '/tools')],
    loadComponent: () => import('./features/funding/broker-callback').then((m) => m.BrokerCallback),
  },
  {
    path: 'academy/funding/:owner/:id',
    title: 'funding',
    canActivate: [fundingGuard, featureGuard('funding', '/tools')],
    loadComponent: () => import('./features/funding/account-page').then((m) => m.AccountPage),
  },
  {
    // "Operar": the user trades their own cTrader account (admins, and users an admin enabled).
    path: 'academy/trade',
    title: 'trade',
    // Kept alive for a while when left, so Fondeos and back is instant (TradeKeeper).
    data: { keepAlive: true },
    canActivate: [tradingGuard, featureGuard('trade', '/tools')],
    loadComponent: () => import('./features/trade/trade').then((m) => m.Trade),
  },
  {
    // cTrader sends users back here after they grant trading access.
    path: 'academy/trade/broker',
    title: 'trade',
    canActivate: [tradingGuard, featureGuard('trade', '/tools')],
    loadComponent: () => import('./features/trade/trade-callback').then((m) => m.TradeCallback),
  },
  {
    path: 'academy/material',
    title: 'material',
    canActivate: [enrolledGuard, featureGuard('material')],
    loadComponent: () => import('./features/repository/repository').then((m) => m.Repository),
  },
  {
    path: 'academy/material/:id',
    title: 'materialItem',
    canActivate: [enrolledGuard, featureGuard('material')],
    loadComponent: () => import('./features/repository/material-view').then((m) => m.MaterialView),
  },
  {
    path: 'academy/exams',
    title: 'exams',
    canActivate: [enrolledGuard, featureGuard('exams')],
    loadComponent: () => import('./features/exams/exams').then((m) => m.Exams),
  },
  {
    path: 'academy/exams/:id',
    title: 'exam',
    canActivate: [enrolledGuard, featureGuard('exams')],
    loadComponent: () => import('./features/exams/exam-take').then((m) => m.ExamTake),
  },
  // The material used to be its own section; keep old links working.
  { path: 'repository', redirectTo: 'academy/material' },

  // Trainers and admins; user management is for admins only.
  // The superadmin only (Cris, 2026-12-11): server check, feature flags, error and order logs.
  {
    path: 'superadmin',
    title: 'superadmin',
    canActivate: [superAdminGuard],
    loadComponent: () => import('./features/superadmin/superadmin').then((m) => m.Superadmin),
  },
  {
    path: 'superadmin/features',
    title: 'superadminFeatures',
    canActivate: [superAdminGuard],
    loadComponent: () =>
      import('./features/superadmin/features/superadmin-features').then(
        (m) => m.SuperadminFeatures,
      ),
  },
  {
    path: 'superadmin/errors',
    title: 'superadminErrors',
    canActivate: [superAdminGuard],
    loadComponent: () => import('./features/superadmin/errors/app-errors').then((m) => m.AppErrors),
  },
  {
    path: 'superadmin/trade-log',
    title: 'adminTradeLog',
    canActivate: [superAdminGuard],
    loadComponent: () =>
      import('./features/superadmin/trade-log/trade-log').then((m) => m.TradeLog),
  },
  {
    path: 'admin',
    title: 'admin',
    canActivate: [staffGuard],
    loadComponent: () => import('./features/admin/admin').then((m) => m.Admin),
  },
  {
    path: 'admin/mentor',
    title: 'adminMentor',
    canActivate: [staffGuard],
    loadComponent: () =>
      import('./features/admin/mentor-dashboard/mentor-dashboard').then((m) => m.MentorDashboard),
  },
  {
    path: 'admin/users',
    title: 'adminUsers',
    canActivate: [staffGuard],
    loadComponent: () => import('./features/admin/users/users').then((m) => m.AdminUsers),
  },
  {
    path: 'admin/news',
    title: 'adminNews',
    canActivate: [staffGuard],
    loadComponent: () => import('./features/admin/news/admin-news').then((m) => m.AdminNews),
  },
  // The order log moved to the superadmin's panel (2026-12-11); old links still work.
  { path: 'admin/trade-log', redirectTo: '/superadmin/trade-log' },
  {
    path: 'admin/reviews',
    title: 'adminReviews',
    canActivate: [adminGuard],
    loadComponent: () =>
      import('./features/admin/reviews/admin-reviews').then((m) => m.AdminReviews),
  },
  {
    path: 'admin/mentorships',
    title: 'adminMentorships',
    canActivate: [staffGuard],
    loadComponent: () =>
      import('./features/admin/mentorships/admin-mentorships').then((m) => m.AdminMentorships),
  },
  {
    path: 'admin/material',
    title: 'adminMaterial',
    canActivate: [staffGuard],
    loadComponent: () =>
      import('./features/admin/material/admin-material').then((m) => m.AdminMaterial),
  },
  {
    path: 'admin/practice',
    title: 'adminPractice',
    canActivate: [staffGuard],
    loadComponent: () =>
      import('./features/admin/practice-review/practice-review').then((m) => m.PracticeReview),
  },
  {
    path: 'admin/evaluations',
    title: 'adminEvaluations',
    canActivate: [staffGuard],
    loadComponent: () =>
      import('./features/admin/evaluations/admin-evaluations').then((m) => m.AdminEvaluations),
  },

  {
    path: 'admin/forms',
    title: 'adminExams',
    canActivate: [staffGuard],
    loadComponent: () => import('./features/admin/exams/admin-exams').then((m) => m.AdminExams),
  },
  {
    path: 'admin/forms/:id',
    title: 'adminExamResults',
    canActivate: [staffGuard],
    loadComponent: () => import('./features/admin/exams/exam-results').then((m) => m.ExamResults),
  },

  {
    path: '**',
    title: 'notFound',
    loadComponent: () => import('./features/not-found/not-found').then((m) => m.NotFound),
  },
];
