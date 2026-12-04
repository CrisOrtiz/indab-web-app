import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { I18n } from '../../../core/i18n/i18n.service';
import { Avatar } from '../../../shared/avatar/avatar';
import { Stars } from '../../../shared/stars/stars';
import type { LandingReview } from '../../reviews/featured-reviews-loader';

/** Reviews longer than this start folded to a few lines, with a "read more" button. */
export const REVIEW_FOLD_CHARS = 180;

/**
 * The landing's testimonials as a horizontal carousel: one card per view on phones (with the
 * next one peeking out), two on tablets and three on desktops. It is a native scroll-snap row,
 * so a finger swipe on iPhone scrolls it with the platform's own momentum; the arrows and the
 * dots move it by a page for mouse and keyboard users. No autoplay, so nobody loses their place.
 */
@Component({
  selector: 'app-review-carousel',
  imports: [Avatar, Stars],
  templateUrl: './review-carousel.html',
  styleUrl: './review-carousel.scss',
})
export class ReviewCarousel {
  readonly reviews = input.required<LandingReview[]>();

  private readonly i18n = inject(I18n);
  protected readonly t = computed(() => this.i18n.messages().landing);
  protected readonly foldChars = REVIEW_FOLD_CHARS;

  private readonly track = viewChild.required<ElementRef<HTMLUListElement>>('track');

  /** Cards that fit side by side right now (measured; 1 until the page is drawn). */
  protected readonly perView = signal(1);
  /** First card that is (mostly) on screen. */
  protected readonly first = signal(0);
  /** Reviews the visitor unfolded. */
  protected readonly expanded = signal<ReadonlySet<string>>(new Set());

  protected readonly pageCount = computed(() =>
    Math.max(1, Math.ceil(this.reviews().length / this.perView())),
  );
  protected readonly pages = computed(() => Array.from({ length: this.pageCount() }, (_, i) => i));
  protected readonly page = computed(() => {
    const last = this.reviews().length - this.perView();
    // The last page may hold fewer cards, so the row ends before reaching its first one.
    return this.first() >= last ? this.pageCount() - 1 : Math.floor(this.first() / this.perView());
  });
  protected readonly atStart = computed(() => this.first() <= 0);
  protected readonly atEnd = computed(() => this.first() >= this.reviews().length - this.perView());

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const track = this.track().nativeElement;
      let frame = 0;
      const measure = () => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => this.measure());
      };
      measure();
      track.addEventListener('scroll', measure, { passive: true });
      const resize =
        typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => measure());
      resize?.observe(track);
      destroyRef.onDestroy(() => {
        cancelAnimationFrame(frame);
        track.removeEventListener('scroll', measure);
        resize?.disconnect();
      });
    });
  }

  protected previous(): void {
    this.goTo(Math.max(0, this.first() - this.perView()));
  }

  protected next(): void {
    this.goTo(Math.min(this.reviews().length - 1, this.first() + this.perView()));
  }

  protected goToPage(page: number): void {
    this.goTo(page * this.perView());
  }

  protected toggle(id: string): void {
    const next = new Set(this.expanded());
    if (!next.delete(id)) {
      next.add(id);
    }
    this.expanded.set(next);
  }

  /** Left and right arrows move a page while the row has the focus. */
  protected onKey(event: KeyboardEvent): void {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      if (event.key === 'ArrowLeft') {
        this.previous();
      } else {
        this.next();
      }
    }
  }

  /** Scrolls the row so card `index` is the first one shown. */
  private goTo(index: number): void {
    const track = this.track().nativeElement;
    const card = track.children[index] as HTMLElement | undefined;
    if (!card) {
      return;
    }
    const reduce =
      typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    // The row is positioned, so `offsetLeft` counts from its padding edge.
    const left = card.offsetLeft - this.paddingLeft(track);
    track.scrollTo({ left, behavior: reduce ? 'auto' : 'smooth' });
    this.first.set(index);
  }

  private measure(): void {
    const track = this.track().nativeElement;
    const card = track.firstElementChild as HTMLElement | null;
    if (!card || !card.offsetWidth) {
      return;
    }
    const gap = parseFloat(getComputedStyle(track).columnGap) || 0;
    const step = card.offsetWidth + gap;
    const style = getComputedStyle(track);
    const visible =
      track.clientWidth -
      (parseFloat(style.paddingLeft) || 0) -
      (parseFloat(style.paddingRight) || 0);
    // n cards fill n * step - gap; a card peeking out on phones does not count.
    this.perView.set(Math.max(1, Math.floor((visible + gap) / step + 0.01)));
    const max = track.scrollWidth - track.clientWidth;
    this.first.set(
      track.scrollLeft >= max - 2
        ? Math.max(0, this.reviews().length - this.perView())
        : Math.round(track.scrollLeft / step),
    );
  }

  private paddingLeft(track: HTMLElement): number {
    return parseFloat(getComputedStyle(track).paddingLeft) || 0;
  }
}
