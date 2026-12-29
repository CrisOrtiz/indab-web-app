import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { SeasonService } from '../../core/season/season.service';
import type { SeasonScene } from './season-scene';

/** How long one celebration stays on screen (`SCENE_SECONDS`). */
export const CELEBRATION_MS = 6000;

/**
 * The season's animation over the whole page, played when someone taps the header's mark, the
 * drawer's button or a seasonal notice (Cris, 2026-12-29): a burst of the date's pieces from the
 * tapped button, the date's own scene and the greeting in gold letters with "te desea INDAB",
 * drawn by `SeasonScene` (loaded on the first tap) on a canvas. It never takes clicks, removes itself after six seconds and
 * shows only the greeting, still, with reduced motion. Screen readers hear the greeting.
 */
@Component({
  selector: 'app-season-celebration',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (playing(); as run) {
      <div class="stage" data-testid="season-celebration" [attr.data-run]="run">
        <canvas #canvas aria-hidden="true"></canvas>
        <p class="greeting" role="status">{{ season.greeting() }}</p>
      </div>
    }
  `,
  styleUrl: './season-celebration.scss',
})
export class SeasonCelebration {
  protected readonly season = inject(SeasonService);
  /** The run number while playing (restarts the animation on another tap), or 0. */
  protected readonly playing = signal(0);
  private readonly canvas = viewChild<ElementRef<HTMLCanvasElement>>('canvas');
  private timer?: ReturnType<typeof setTimeout>;
  private frame = 0;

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
    // Draws once the run's canvas is on the page.
    effect(() => {
      const canvas = this.canvas()?.nativeElement;
      const run = this.playing();
      if (canvas && run) untracked(() => void this.draw(canvas, run));
    });
    inject(DestroyRef).onDestroy(() => this.stop());
  }

  private play(run: number): void {
    if (!this.season.seasons().length) {
      return;
    }
    this.stop();
    this.playing.set(0);
    // A new run number re-creates the stage and its canvas.
    queueMicrotask(() => this.playing.set(run));
    this.timer = setTimeout(() => this.stop(), CELEBRATION_MS);
  }

  private stop(): void {
    clearTimeout(this.timer);
    if (this.frame) cancelAnimationFrame(this.frame);
    this.playing.set(0);
  }

  private async draw(canvas: HTMLCanvasElement, run: number): Promise<void> {
    const header = document.querySelector('[data-testid="season-mark"]');
    const box = header?.getBoundingClientRect();
    const origin =
      this.season.origin() ??
      (box
        ? { x: box.left + box.width / 2, y: box.top + box.height / 2 }
        : { x: innerWidth / 2, y: 30 });
    let scene: SeasonScene;
    try {
      // The drawing code downloads on the first tap only, not with the site.
      const { SeasonScene } = await import('./season-scene');
      scene = await SeasonScene.create(canvas, {
        keys: this.season.seasons(),
        title: this.season.title(),
        origin,
        width: innerWidth,
        height: innerHeight,
        still: matchMedia('(prefers-reduced-motion: reduce)').matches,
      });
    } catch {
      // No canvas (very old browsers, tests): the greeting text still shows.
      return;
    }
    if (this.playing() !== run) return;
    const start = performance.now();
    const tick = (now: number) => {
      if (this.playing() !== run) return;
      scene.render(Math.min(CELEBRATION_MS, now - start) / 1000);
      this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
  }
}
