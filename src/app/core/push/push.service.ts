import { Injectable, Injector, inject } from '@angular/core';
import { Router } from '@angular/router';
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { FIREBASE_APP, FIRESTORE_LOADER } from '../firebase/firebase.providers';
import { LANGUAGES, Language } from '../i18n/i18n.service';
import {
  DEFAULT_PUSH_SETTINGS,
  PUSH_TOPICS,
  PushSettings,
  PushState,
  PushToken,
  pushPath,
} from '../models/push';

/** The worker that shows INDAB's notifications (public/push-worker.js), apart from the app's. */
export const PUSH_WORKER = '/push-worker.js';
export const PUSH_SCOPE = '/push/';

/** What this device saved, so a visit knows push is on for this user without asking. */
export const PUSH_DEVICE_KEY = 'indab.push';

/** A saved token is written again after this long, so the server knows it is still in use. */
const REFRESH_MS = 7 * 24 * 60 * 60 * 1000;

/** The message the worker sends an open page when a notification is tapped. */
export const PUSH_OPEN_MESSAGE = 'indab-push-open';

interface DeviceRecord {
  uid: string;
  token: string;
  lang: PushToken['lang'];
  at: number;
}

/** The short code of a site language, the one notifications are written in. */
export function pushLanguage(language: Language): PushToken['lang'] {
  return (LANGUAGES.find((l) => l.code === language)?.param ?? 'es') as PushToken['lang'];
}

/**
 * Push notifications through Firebase Cloud Messaging (Cris, 2026-12-15). A device turns push on
 * here: the browser asks the user to allow it, and the device's token is saved under the user, so
 * the Cloud Functions can reach it. Nothing loads until it is used, so specs and pages that never
 * touch push pay nothing.
 */
@Injectable({ providedIn: 'root' })
export class PushService {
  private readonly injector = inject(Injector);
  private listening = false;

  /** Whether this browser can get push at all. */
  async supported(): Promise<boolean> {
    if (
      typeof window === 'undefined' ||
      typeof navigator === 'undefined' ||
      !('serviceWorker' in navigator) ||
      !('PushManager' in window) ||
      !('Notification' in window)
    ) {
      return false;
    }
    try {
      const m = await import('firebase/messaging');
      return await m.isSupported();
    } catch {
      return false;
    }
  }

  /** Push on this device for this user. */
  async state(uid: string): Promise<PushState> {
    if (!(await this.supported())) return 'unsupported';
    if (Notification.permission === 'denied') return 'blocked';
    return Notification.permission === 'granted' && this.device()?.uid === uid ? 'on' : 'off';
  }

  /** Asks the browser to allow notifications and saves this device's token. */
  async enable(uid: string, language: Language): Promise<PushState> {
    if (!(await this.supported())) return 'unsupported';
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') return permission === 'denied' ? 'blocked' : 'off';
    await this.save(uid, await this.token(), pushLanguage(language), true);
    return 'on';
  }

  /** Stops push on this device: its token is dropped here and at Firebase. */
  async disable(uid: string): Promise<void> {
    const device = this.device();
    try {
      const m = await import('firebase/messaging');
      await m.deleteToken(m.getMessaging(this.injector.get(FIREBASE_APP)));
    } catch {
      // Already gone, or this browser never had one.
    }
    if (device?.uid === uid) {
      const firestore = await this.injector.get(FIRESTORE_LOADER).load();
      await deleteDoc(doc(firestore, 'users', uid, 'pushTokens', device.token)).catch(
        () => undefined,
      );
    }
    localStorage.removeItem(PUSH_DEVICE_KEY);
  }

  /**
   * On every visit with push on: the token can change, and the language too. Writes only when
   * something changed or a week went by. Never throws.
   */
  async refresh(uid: string, language: Language): Promise<void> {
    try {
      if ((await this.state(uid)) !== 'on') return;
      await this.save(uid, await this.token(), pushLanguage(language), false);
    } catch {
      // Push stays as it was; the next visit tries again.
    }
  }

  /** Which kinds of notification the user wants, and whether push is on at all. */
  async settings(uid: string): Promise<PushSettings> {
    return (await this.savedSettings(uid)) ?? { ...DEFAULT_PUSH_SETTINGS };
  }

  /** The same, or null while the user never chose: everything checked and push not asked yet. */
  async savedSettings(uid: string): Promise<PushSettings | null> {
    const firestore = await this.injector.get(FIRESTORE_LOADER).load();
    const snapshot = await getDoc(doc(firestore, 'users', uid, 'settings', 'push'));
    if (!snapshot.exists()) return null;
    const data = (snapshot.data() ?? {}) as Partial<Record<keyof PushSettings, unknown>>;
    const settings = { ...DEFAULT_PUSH_SETTINGS };
    for (const key of ['enabled', ...PUSH_TOPICS] as const) {
      const value = data[key];
      if (typeof value === 'boolean') settings[key] = value;
    }
    return settings;
  }

  async saveSettings(uid: string, settings: PushSettings): Promise<void> {
    const firestore = await this.injector.get(FIRESTORE_LOADER).load();
    const fields: Record<string, unknown> = { enabled: settings.enabled };
    for (const topic of PUSH_TOPICS) fields[topic] = settings[topic];
    await setDoc(doc(firestore, 'users', uid, 'settings', 'push'), {
      ...fields,
      updatedAt: serverTimestamp(),
    });
  }

  /** A tapped notification opens its page in the app that is already open. */
  listenForTaps(router: Router): void {
    if (this.listening || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }
    this.listening = true;
    navigator.serviceWorker.addEventListener('message', (event: MessageEvent) => {
      const data = event.data as { type?: string; url?: unknown } | null;
      if (data?.type === PUSH_OPEN_MESSAGE) void router.navigateByUrl(pushPath(data.url));
    });
  }

  private device(): DeviceRecord | null {
    try {
      const record = JSON.parse(localStorage.getItem(PUSH_DEVICE_KEY) ?? 'null') as DeviceRecord;
      return record?.uid && record.token ? record : null;
    } catch {
      return null;
    }
  }

  private async token(): Promise<string> {
    const registration = await navigator.serviceWorker.register(PUSH_WORKER, {
      scope: PUSH_SCOPE,
    });
    await activated(registration);
    const m = await import('firebase/messaging');
    return m.getToken(m.getMessaging(this.injector.get(FIREBASE_APP)), {
      serviceWorkerRegistration: registration,
    });
  }

  private async save(
    uid: string,
    token: string,
    lang: PushToken['lang'],
    force: boolean,
  ): Promise<void> {
    const previous = this.device();
    const same =
      previous?.uid === uid &&
      previous.token === token &&
      previous.lang === lang &&
      Date.now() - previous.at < REFRESH_MS;
    if (same && !force) return;
    const firestore = await this.injector.get(FIRESTORE_LOADER).load();
    if (previous?.uid === uid && previous.token !== token) {
      await deleteDoc(doc(firestore, 'users', uid, 'pushTokens', previous.token)).catch(
        () => undefined,
      );
    }
    await setDoc(doc(firestore, 'users', uid, 'pushTokens', token), {
      token,
      lang,
      updatedAt: serverTimestamp(),
    });
    const record: DeviceRecord = { uid, token, lang, at: Date.now() };
    localStorage.setItem(PUSH_DEVICE_KEY, JSON.stringify(record));
  }
}

/** Resolves once the worker runs: a token needs an active worker. */
function activated(registration: ServiceWorkerRegistration): Promise<void> {
  if (registration.active) return Promise.resolve();
  const worker = registration.installing ?? registration.waiting;
  if (!worker) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      if (worker.state === 'activated') {
        worker.removeEventListener('statechange', done);
        resolve();
      }
    };
    worker.addEventListener('statechange', done);
    done();
  });
}
