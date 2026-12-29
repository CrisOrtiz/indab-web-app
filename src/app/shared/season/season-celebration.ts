import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, signal, untracked } from '@angular/core';
import { SeasonService } from '../../core/season/season.service';

/** How long one celebration stays on screen. */
export const CELEBRATION_MS = 3200;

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

const COLORS = ['var(--color-season-gold)', '#f5d06f', '#ffffff', '#e8b13a', '#c0c0c0'];
const RAYS = Array.from({ length: 14 }, (_, i) => (360 / 14) * i);

/**
 * The animation of the season, played over the whole page when someone taps the header's mark
 * (Cris, 2026-12-29). New Year: fireworks and the greeting in the middle. It never takes clicks
 * (pointer-events: none), removes itself after a few seconds and shows only the greeting with
 * reduced motion.
 */
@Component({
  selector: 'app-season-celebration',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (playing(); as run) {
      <div class="stage" aria-hidden="true" data-testid="season-celebration" [attr.data-run]="run">
        @for (b of bursts(); track b.id) {
          <span
            class="burst"
            [style.left.%]="b.x"
            [style.top.%]="b.y"
            [style.animation-delay.s]="b.delay"
            [style.--size.px]="b.size"
            [style.color]="b.color"
          >
            @for (angle of rays; track angle) {
              <i [style.--angle.deg]="angle" [style.animation-delay.s]="b.delay"></i>
            }
          </span>
        }
        <p class="greeting">{{ season.greeting() }}</p>
      </div>
    }
  `,
  styleUrl: './season-celebration.scss',
})
export class SeasonCelebration {
  protected readonly season = inject(SeasonService);
  protected readonly rays = RAYS;
  /** The run number while playing (restarts the animation on another tap), or 0. */
  protected readonly playing = signal(0);
  protected readonly bursts = signal<Burst[]>([]);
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
    const bursts: Burst[] = Array.from({ length: 9 }, (_, i) => ({
      id: run * 100 + i,
      x: 12 + Math.random() * 76,
      y: 12 + Math.random() * 50,
      delay: i * 0.22 + Math.random() * 0.15,
      color: COLORS[i % COLORS.length],
      size: 60 + Math.random() * 60,
    }));
    this.bursts.set(bursts);
    this.playing.set(0);
    // A new run number re-creates the stage, so the CSS animations start over.
    queueMicrotask(() => this.playing.set(run));
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.playing.set(0), CELEBRATION_MS);
  }
}
