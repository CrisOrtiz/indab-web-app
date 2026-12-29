import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Unsubscribe } from 'firebase/firestore';
import { environment } from '../../../../environments/environment';
import { type CopierSettings, type CopierStatus, engineState } from '../../../core/models/copier';
import { I18n } from '../../../core/i18n/i18n.service';
import { CopierService } from '../../copier/copier.service';

/** What the stream server's `/health` answers (functions/src/stream/server.ts). */
export interface StreamHealth {
  ok: true;
  version: string | null;
  uptimeSeconds: number;
  sockets: number;
  ctrader: { demo: boolean; live: boolean; accounts: number; spots: number };
  copier: 'sleeping' | 'starting' | 'running' | 'failed' | null;
}

type CheckState =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'ok'; health: StreamHealth }
  | { kind: 'error' }
  | { kind: 'unset' };

/** The stream server's `/health` address from its WebSocket address, or null if none is set. */
export function healthUrl(streamUrl: string): string | null {
  if (!streamUrl) return null;
  try {
    const url = new URL(streamUrl);
    url.protocol = url.protocol === 'ws:' ? 'http:' : 'https:';
    url.pathname = '/health';
    url.search = '';
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * `/superadmin` panel (Cris, 2026-12-28): the always-on server (real-time candles, INDAB Bot) and
 * the bot. The bot's heartbeat (`copier/status`) shows live; the server's `/health` is asked only
 * on click, like the Cloud Functions check.
 */
@Component({
  selector: 'app-stream-check',
  imports: [RouterLink],
  templateUrl: './stream-check.html',
  styleUrls: ['../server-check/server-check.scss', './stream-check.scss'],
})
export class StreamCheck {
  protected readonly i18n = inject(I18n);
  private readonly copier = inject(CopierService);

  protected readonly state = signal<CheckState>({ kind: 'idle' });
  protected readonly settings = signal<CopierSettings | null>(null);
  protected readonly status = signal<CopierStatus | null>(null);
  protected readonly botError = signal(false);
  private readonly now = signal(Date.now());
  protected readonly engine = computed(() => engineState(this.status(), this.now()));
  protected readonly lastBeat = computed(() => {
    const at = this.status()?.beatAt?.toDate();
    return at
      ? new Intl.DateTimeFormat(this.i18n.language(), {
          dateStyle: 'short',
          timeStyle: 'medium',
        }).format(at)
      : null;
  });

  constructor() {
    const stops: Unsubscribe[] = [
      this.copier.watchSettings(
        (s) => this.settings.set(s),
        () => this.botError.set(true),
      ),
      this.copier.watchStatus(
        (s) => this.status.set(s),
        () => this.botError.set(true),
      ),
    ];
    // A heartbeat that stops arriving turns the dot red without a new snapshot.
    const clock = setInterval(() => this.now.set(Date.now()), 15_000);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(clock);
      for (const stop of stops) stop();
    });
  }

  async check(): Promise<void> {
    if (this.state().kind === 'checking') return;
    const url = healthUrl(environment.streamUrl);
    if (!url) {
      this.state.set({ kind: 'unset' });
      return;
    }
    this.state.set({ kind: 'checking' });
    try {
      const response = await fetch(url, { cache: 'no-store' });
      const health = (await response.json()) as StreamHealth;
      this.state.set(response.ok && health?.ok ? { kind: 'ok', health } : { kind: 'error' });
    } catch {
      this.state.set({ kind: 'error' });
    }
  }

  /** "2 h 5 min" style uptime. */
  protected uptime(seconds: number): string {
    const t = this.i18n.messages().superadmin.stream;
    const days = Math.floor(seconds / 86_400);
    const hours = Math.floor((seconds % 86_400) / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    return t.uptime(days, hours, minutes);
  }
}
