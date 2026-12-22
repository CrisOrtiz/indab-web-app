import { Component, effect, inject, input, signal, untracked } from '@angular/core';
import { AuthService } from '../../core/auth/auth.service';
import { I18n } from '../../core/i18n/i18n.service';
import { DEFAULT_PUSH_SETTINGS } from '../../core/models/push';
import { PushService } from '../../core/push/push.service';
import { Icon } from '../../shared/icon/icon';

/** This device was told "not now", for this user. */
export const PUSH_PROMPT_KEY = 'indab.pushPrompt';

/**
 * On "Operar" and "Fondeo" (Cris, 2026-12-15): the alerts and the funding notices are on by
 * default for everyone with access, but a browser sends push only once its user allows it. So
 * this asks, with one button, whoever has never chosen, or has push on elsewhere but not on this
 * device. It never asks someone who turned push off, nor again on a device told "not now".
 */
@Component({
  selector: 'app-push-prompt',
  imports: [Icon],
  templateUrl: './push-prompt.html',
  styleUrl: './push-prompt.scss',
})
export class PushPrompt {
  private readonly push = inject(PushService);
  private readonly auth = inject(AuthService);
  protected readonly i18n = inject(I18n);

  /** The page it stands on, and so the access it needs. */
  readonly area = input.required<'trade' | 'funding'>();

  protected readonly show = signal(false);
  protected readonly busy = signal(false);
  protected readonly failed = signal(false);

  constructor() {
    effect(() => {
      const uid = this.auth.user()?.uid;
      const access = this.area() === 'trade' ? this.auth.hasTrading() : this.auth.hasFunding();
      if (!uid || !access) {
        this.show.set(false);
        return;
      }
      untracked(() => void this.check(uid));
    });
  }

  private async check(uid: string): Promise<void> {
    try {
      if (dismissed(uid)) return;
      if ((await this.push.state(uid)) !== 'off') return;
      const saved = await this.push.savedSettings(uid);
      this.show.set(saved === null || saved.enabled);
    } catch {
      this.show.set(false);
    }
  }

  protected async enable(): Promise<void> {
    const uid = this.auth.user()?.uid;
    if (!uid || this.busy()) return;
    this.busy.set(true);
    this.failed.set(false);
    try {
      const state = await this.push.enable(uid, this.i18n.language());
      if (state === 'on') {
        const saved = (await this.push.savedSettings(uid)) ?? DEFAULT_PUSH_SETTINGS;
        if (!saved.enabled) await this.push.saveSettings(uid, { ...saved, enabled: true });
        this.show.set(false);
      } else if (state === 'blocked' || state === 'unsupported') {
        this.show.set(false);
      }
    } catch {
      this.failed.set(true);
    } finally {
      this.busy.set(false);
    }
  }

  protected later(): void {
    const uid = this.auth.user()?.uid;
    if (uid) {
      try {
        localStorage.setItem(PUSH_PROMPT_KEY, uid);
      } catch {
        // Private mode: it asks again next visit.
      }
    }
    this.show.set(false);
  }
}

function dismissed(uid: string): boolean {
  try {
    return localStorage.getItem(PUSH_PROMPT_KEY) === uid;
  } catch {
    return false;
  }
}
