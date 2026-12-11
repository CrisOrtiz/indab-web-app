import { Component, inject, signal } from '@angular/core';
import { CLOUD_FUNCTIONS } from '../../../core/firebase/firebase.providers';
import { I18n } from '../../../core/i18n/i18n.service';

/** What the `health` function answers (functions/src/health.ts). */
export interface HealthResult {
  ok: true;
  uid: string;
  appCheck: boolean;
  region: string;
  time: string;
}

type CheckState =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'ok'; result: HealthResult }
  | { kind: 'error'; code: string };

/**
 * Admin panel that calls the `health` Cloud Function on click: shows whether the server answers
 * and whether App Check verified this visit, so the setup can be checked before App Check is
 * enforced. Never calls on its own.
 */
@Component({
  selector: 'app-server-check',
  templateUrl: './server-check.html',
  styleUrl: './server-check.scss',
})
export class ServerCheck {
  protected readonly i18n = inject(I18n);
  private readonly functions = inject(CLOUD_FUNCTIONS);

  protected readonly state = signal<CheckState>({ kind: 'idle' });

  async check(): Promise<void> {
    if (this.state().kind === 'checking') return;
    this.state.set({ kind: 'checking' });
    try {
      const result = await this.functions.call<undefined, HealthResult>('health');
      this.state.set({ kind: 'ok', result });
    } catch (error) {
      const code = (error as { code?: string }).code ?? 'unknown';
      this.state.set({ kind: 'error', code });
    }
  }
}
