import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { AuthService } from '../../core/auth/auth.service';
import { I18n } from '../../core/i18n/i18n.service';
import {
  DEFAULT_PUSH_SETTINGS,
  PUSH_TOPICS,
  PushSettings,
  PushState,
  PushTopic,
  STAFF_PUSH_TOPICS,
  STUDENT_PUSH_TOPICS,
} from '../../core/models/push';
import { PushService } from '../../core/push/push.service';

/** iPhone and iPad get push only from the app added to the home screen. */
function onIos(): boolean {
  if (typeof navigator === 'undefined') return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

/**
 * Part of `/profile` (Cris, 2026-12-15): the checkbox that turns push notifications on or off, and
 * one checkbox per kind of notice. With push off the kinds are hidden and nothing goes out, on any
 * device, but they keep their marks for when it is turned on again.
 */
@Component({
  selector: 'app-push-settings',
  templateUrl: './push-settings.html',
  styleUrls: ['../profile/profile.scss', './notification-settings.scss'],
})
export class PushSettingsPanel {
  private readonly push = inject(PushService);
  protected readonly auth = inject(AuthService);
  protected readonly i18n = inject(I18n);

  protected readonly state = signal<PushState | null>(null);
  protected readonly settings = signal<PushSettings>(DEFAULT_PUSH_SETTINGS);
  protected readonly busy = signal(false);
  protected readonly status = signal<{ kind: 'error' | 'notice'; text: string } | null>(null);
  protected readonly ios = onIos();

  /** Push is on for this user and reaches this device. */
  protected readonly on = computed(() => this.settings().enabled && this.state() === 'on');

  /**
   * Only the kinds this user can get (Cris, 2026-12-15): Operar alerts with trading and the funding
   * ones with funding; a student's own notices for everyone; and, for mentors and admins, the
   * activity of the students they follow. An admin has trading and funding, so sees them all.
   */
  protected readonly topics = computed<PushTopic[]>(() => {
    const staff = this.auth.isStaff();
    return PUSH_TOPICS.filter((topic) => {
      if (topic === 'trade') return this.auth.hasTrading();
      if (topic === 'seasons') return true;
      if (topic === 'fundingGoals' || topic === 'fundingDaily') return this.auth.hasFunding();
      if (STAFF_PUSH_TOPICS.includes(topic)) return staff;
      return STUDENT_PUSH_TOPICS.includes(topic);
    });
  });

  constructor() {
    effect(() => {
      const uid = this.auth.user()?.uid;
      if (!uid) return;
      untracked(() => void this.load(uid));
    });
  }

  protected label(topic: PushTopic): string {
    return this.i18n.messages().push[topic];
  }

  protected hint(topic: PushTopic): string {
    return this.i18n.messages().push[`${topic}Hint` as const];
  }

  private async load(uid: string): Promise<void> {
    const [state, settings] = await Promise.all([
      this.push.state(uid).catch((): PushState => 'unsupported'),
      this.push.settings(uid).catch(() => DEFAULT_PUSH_SETTINGS),
    ]);
    this.state.set(state);
    this.settings.set(settings);
  }

  protected async toggle(topic: PushTopic, checked: boolean): Promise<void> {
    await this.save({ ...this.settings(), [topic]: checked });
  }

  /** The general checkbox. */
  protected async setOn(checked: boolean): Promise<void> {
    if (checked) await this.enable();
    else await this.disable();
  }

  /** Asks the browser, saves this device and turns push on, with the kinds as they were. */
  private async enable(): Promise<void> {
    const uid = this.auth.user()?.uid;
    if (!uid || this.busy()) return;
    const t = this.i18n.messages().push;
    this.busy.set(true);
    this.status.set(null);
    try {
      const state = await this.push.enable(uid, this.i18n.language());
      this.state.set(state);
      if (state === 'on' && !this.settings().enabled) {
        await this.save({ ...this.settings(), enabled: true }, false);
      }
    } catch {
      this.status.set({ kind: 'error', text: t.failed });
    } finally {
      this.busy.set(false);
    }
  }

  /** Off everywhere: nothing goes out, and this device forgets its token. The kinds stay. */
  private async disable(): Promise<void> {
    const uid = this.auth.user()?.uid;
    if (!uid || this.busy()) return;
    this.busy.set(true);
    this.status.set(null);
    try {
      await this.save({ ...this.settings(), enabled: false }, false);
      await this.push.disable(uid);
      this.state.set(await this.push.state(uid));
    } finally {
      this.busy.set(false);
    }
  }

  private async save(settings: PushSettings, tell = true): Promise<void> {
    const uid = this.auth.user()?.uid;
    if (!uid) return;
    const t = this.i18n.messages().push;
    const before = this.settings();
    this.settings.set(settings);
    try {
      await this.push.saveSettings(uid, settings);
      if (tell) this.status.set({ kind: 'notice', text: t.saved });
    } catch {
      this.settings.set(before);
      this.status.set({ kind: 'error', text: t.saveFailed });
    }
  }
}
