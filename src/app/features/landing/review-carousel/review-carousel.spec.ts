import { ApplicationRef, Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { I18n } from '../../../core/i18n/i18n.service';
import type { LandingReview } from '../../reviews/featured-reviews-loader';
import { REVIEW_FOLD_CHARS, ReviewCarousel } from './review-carousel';

@Component({
  imports: [ReviewCarousel],
  template: `<app-review-carousel [reviews]="reviews()" />`,
})
class Host {
  readonly reviews = signal<LandingReview[]>([]);
}

const review = (id: string, text = 'Muy buena academia de trading.'): LandingReview => ({
  id,
  name: `Estudiante ${id}`,
  photoURL: null,
  rating: 5,
  text,
});

describe('ReviewCarousel', () => {
  const scrollTo = vi.fn();

  beforeEach(() => {
    scrollTo.mockClear();
    (Element.prototype as unknown as { scrollTo: typeof scrollTo }).scrollTo = scrollTo;
  });

  afterEach(() => {
    delete (Element.prototype as Partial<Element>).scrollTo;
  });

  const render = async (reviews: LandingReview[]) => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.reviews.set(reviews);
    await fixture.whenStable();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  };

  it('puts every review in a labelled, swipeable row of slides', async () => {
    const { el } = await render([review('a'), review('b'), review('c')]);
    const region = el.querySelector('[aria-roledescription="carousel"]')!;
    expect(region.getAttribute('aria-label')).toBe('Reseñas de estudiantes');
    const slides = region.querySelectorAll('li.review');
    expect(slides.length).toBe(3);
    expect(slides[1].getAttribute('aria-label')).toBe('Reseña 2 de 3');
    expect(slides[0].querySelector('blockquote')?.textContent).toBe(
      '“Muy buena academia de trading.”',
    );
    expect(slides[0].textContent).toContain('Estudiante a');
    expect(slides[0].textContent).toContain('Estudiante de INDAB');
  });

  it('hides the controls when one review is all there is', async () => {
    const { el } = await render([review('a')]);
    expect(el.querySelector('.controls')).toBeNull();
  });

  it('moves with the arrows and the dots, and disables the arrow at each end', async () => {
    const { fixture, el } = await render([review('a'), review('b'), review('c')]);
    const [prev, next] = [...el.querySelectorAll<HTMLButtonElement>('.arrow')];
    expect(prev.getAttribute('aria-label')).toBe('Reseñas anteriores');
    expect(next.getAttribute('aria-label')).toBe('Reseñas siguientes');
    expect(prev.disabled).toBe(true);
    const dots = el.querySelectorAll<HTMLButtonElement>('.dot');
    expect(dots.length).toBe(3);
    expect(dots[0].getAttribute('aria-current')).toBe('true');
    expect(dots[2].getAttribute('aria-label')).toBe('Ir a la página 3 de 3');

    next.click();
    await fixture.whenStable();
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(prev.disabled).toBe(false);
    expect(dots[1].getAttribute('aria-current')).toBe('true');

    dots[2].click();
    await fixture.whenStable();
    expect(next.disabled).toBe(true);
    expect(dots[2].classList).toContain('on');

    el.querySelector('.track')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    await fixture.whenStable();
    expect(dots[1].getAttribute('aria-current')).toBe('true');
  });

  it('folds long reviews behind a read more button', async () => {
    const long = 'Aprendí a respetar mi plan. '.repeat(Math.ceil(REVIEW_FOLD_CHARS / 20));
    const { fixture, el } = await render([review('a', long), review('b')]);
    const [first, second] = [...el.querySelectorAll('li.review')];
    expect(second.querySelector('.more')).toBeNull();
    const quote = first.querySelector('blockquote')!;
    const more = first.querySelector<HTMLButtonElement>('.more')!;
    expect(quote.classList).toContain('folded');
    expect(more.textContent?.trim()).toBe('Leer más');
    expect(more.getAttribute('aria-expanded')).toBe('false');
    more.click();
    await fixture.whenStable();
    expect(quote.classList).not.toContain('folded');
    expect(more.textContent?.trim()).toBe('Leer menos');
    expect(more.getAttribute('aria-expanded')).toBe('true');
  });

  it('is translated', async () => {
    const { el } = await render([review('a'), review('b')]);
    await TestBed.inject(I18n).use('pt-BR');
    await TestBed.inject(ApplicationRef).whenStable();
    expect(el.querySelector('.arrow')?.getAttribute('aria-label')).toBe('Depoimentos anteriores');
    await TestBed.inject(I18n).use('en-US');
    await TestBed.inject(ApplicationRef).whenStable();
    expect(el.querySelector('li')?.getAttribute('aria-label')).toBe('Review 1 of 2');
  });
});
