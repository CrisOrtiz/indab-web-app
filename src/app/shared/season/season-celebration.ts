import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { SeasonService } from '../../core/season/season.service';
import { seasonArt } from './season-art';

/** How long one celebration stays on screen. */
export const CELEBRATION_MS = 3600;

interface Burst {
  id: number;
  /** Position in percent of the window. */
  x: number;
  y: number;
  /** Delay in seconds. */
  delay: number;
  color: string;
  /** Spread in px. */
  size: number;
}

interface Flyer {
  id: number;
  art: SafeHtml;
  /** Start across the window, in percent. */
  x: number;
  /** Sideways drift in px. */
  drift: number;
  delay: number;
  duration: number;
  spin: number;
  size: number;
}

const RAYS = Array.from({ length: 14 }, (_, i) => (360 / 14) * i);

/**
 * The season's animation over the whole page, played when someone taps the header's mark or the
 * greeting by a title (Cris, 2026-12-29): the date's own pieces fall (or rise: hearts, balloons),
 * with fireworks on New Year, and the greeting in the middle. It never takes clicks, removes
 * itself after a few seconds and shows only the greeting with reduced motion.
 */
@Component({
  selector: 'app-season-celebration',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (playing(); as run) {
      <div
        class="stage"
        [class.rise]="rise()"
        aria-hidden="true"
        data-testid="season-celebration"
        [attr.data-run]="run"
      >
        @for (b of bursts(); track b.id) {
          <span
            class="burst"
            [style.left.%]="b.x"
            [style.top.%]="b.y"
            [style.--size.px]="b.size"
            [style.color]="b.color"
          >
            @for (angle of rays; track angle) {
              <i [style.--angle.deg]="angle" [style.animation-delay.s]="b.delay"></i>
            }
          </span>
        }
        @for (f of flyers(); track f.id) {
          <svg
            class="flyer"
            viewBox="-22 -22 44 44"
            [style.left.%]="f.x"
            [style.width.px]="f.size"
            [style.height.px]="f.size"
            [style.--drift.px]="f.drift"
            [style.--spin.deg]="f.spin"
            [style.animation-delay.s]="f.delay"
            [style.animation-duration.s]="f.duration"
            [innerHTML]="f.art"
          ></svg>
        }
        <p class="greeting">{{ season.greeting() }}</p>
      </div>
    }
  `,
  styleUrl: './season-celebration.scss',
})
export class SeasonCelebration {
  protected readonly season = inject(SeasonService);
  private readonly sanitizer = inject(DomSanitizer);
  protected readonly rays = RAYS;
  /** The run number while playing (restarts the animation on another tap), or 0. */
  protected readonly playing = signal(0);
  protected readonly bursts = signal<Burst[]>([]);
  protected readonly flyers = signal<Flyer[]>([]);
  protected readonly rise = signal(false);
  private timer?: ReturnType<typeof setTimeout>;

  constructor() {
    let seen = this.season.celebrations();
    effect(() => {
      const count = this.season.celebrations();
      if (count === seen) {
        return;
      }
      seen = count;
      untracked(() => this.play(count));
    });
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
  }

  private play(run: number): void {
    const keys = this.season.seasons();
    if (!keys.length) {
      return;
    }
    const art = seasonArt(keys).celebration;
    const colors = art.fireworks ?? [];
    this.bursts.set(
      colors.length
        ? Array.from({ length: 8 }, (_, i) => ({
            id: run * 1000 + i,
            x: 12 + Math.random() * 76,
            y: 10 + Math.random() * 45,
            delay: i * 0.25 + Math.random() * 0.15,
            color: colors[i % colors.length],
            size: 60 + Math.random() * 60,
          }))
        : [],
    );
    // Our own constant drawings (season-art.ts), never user text.
    const pieces = art.pieces.map((p) => this.sanitizer.bypassSecurityTrustHtml(p));
    this.flyers.set(
      Array.from({ length: colors.length ? 10 : 22 }, (_, i) => ({
        id: run * 1000 + 100 + i,
        art: pieces[i % pieces.length],
        x: 2 + Math.random() * 92,
        drift: (Math.random() - 0.5) * 120,
        delay: Math.random() * 1.2,
        duration: 2 + Math.random() * 1.2,
        spin: (Math.random() - 0.5) * 360,
        size: 28 + Math.random() * 22,
      })),
    );
    this.rise.set(!!art.rise);
    this.playing.set(0);
    // A new run number re-creates the stage, so the CSS animations start over.
    queueMicrotask(() => this.playing.set(run));
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.playing.set(0), CELEBRATION_MS);
  }
}
