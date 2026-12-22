import { isPlatformBrowser } from '@angular/common';
import { PLATFORM_ID, inject } from '@angular/core';
import { CanActivateFn, Router, UrlTree } from '@angular/router';
import { FIRESTORE_LOADER } from '../firebase/firebase.providers';
import { AuthService } from './auth.service';

/**
 * Where a signed-in user goes before any page: `/account-setup` while their email is
 * unconfirmed, their details are missing or they have not accepted the current legal texts (see
 * `AuthService.setupStep`), then back here.
 */
function pendingSetup(auth: AuthService, router: Router, url: string): UrlTree | null {
  return auth.setupStep()
    ? router.createUrlTree(['/account-setup'], { queryParams: { returnUrl: url } })
    : null;
}

/** Allows signed-in users; sends everyone else to the login page. */
export const authGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.whenReady();
  if (!auth.isLoggedIn()) {
    return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
  }
  return pendingSetup(auth, router, state.url) ?? true;
};

/** The account setup page: only for signed-in users with a step left. */
export const setupGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.whenReady();
  if (!auth.isLoggedIn()) {
    return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
  }
  return auth.setupStep() !== null || router.createUrlTree(['/academy']);
};

/** Keeps signed-in users away from the login and register pages. */
export const guestGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.whenReady();
  return !auth.isLoggedIn() || router.createUrlTree(['/academy']);
};

/** Allows enrolled users (and admins). Firestore rules enforce the same check on the data. */
export const enrolledGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.whenReady();
  if (!auth.isLoggedIn()) {
    return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
  }
  return (
    pendingSetup(auth, router, state.url) ??
    (auth.hasAcademyAccess() || router.createUrlTree(['/academy']))
  );
};

/** Allows trainers and admins. Firestore rules enforce the same check on the data. */
export const staffGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.whenReady();
  if (!auth.isLoggedIn()) {
    return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
  }
  return (
    pendingSetup(auth, router, state.url) ?? (auth.isStaff() || router.createUrlTree(['/academy']))
  );
};

/** Allows admins only. Firestore rules enforce the same check on the data. */
export const adminGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.whenReady();
  if (!auth.isLoggedIn()) {
    return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
  }
  return (
    pendingSetup(auth, router, state.url) ?? (auth.isAdmin() || router.createUrlTree(['/academy']))
  );
};

/** The superadmin only (e.g. the "Operar" order log); other admins go back to `/admin`. */
export const superAdminGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.whenReady();
  if (!auth.isLoggedIn()) {
    return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
  }
  return (
    pendingSetup(auth, router, state.url) ??
    (auth.isSuperAdmin() || router.createUrlTree([auth.isAdmin() ? '/admin' : '/academy']))
  );
};

/**
 * Not a check: starts downloading the Firestore SDK while the visitor fills in the login or
 * register form, so the academy opens quickly after signing in.
 */
export const preloadFirestore: CanActivateFn = () => {
  if (isPlatformBrowser(inject(PLATFORM_ID))) {
    inject(FIRESTORE_LOADER)
      .load()
      .catch(() => undefined);
  }
  return true;
};

/**
 * The trading tool ("Operar", /academy/trade): users an admin turned it on for, and admins. The
 * Cloud Functions check the same before any call reaches cTrader.
 */
export const tradingGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.whenReady();
  if (!auth.isLoggedIn()) {
    return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
  }
  return (
    pendingSetup(auth, router, state.url) ?? (auth.hasTrading() || router.createUrlTree(['/tools']))
  );
};

/**
 * The funded accounts tool: users an admin turned it on for, admins, and trainers (who see the
 * accounts students share with them). Firestore rules enforce the same on the data.
 */
export const fundingGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.whenReady();
  if (!auth.isLoggedIn()) {
    return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
  }
  return (
    pendingSetup(auth, router, state.url) ??
    (auth.hasFunding() || auth.isStaff() || router.createUrlTree(['/academy']))
  );
};
