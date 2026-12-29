import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, vi } from 'vitest';
import { SeasonService } from '../../core/season/season.service';
import { fakeSeason } from '../../core/season/testing';
import { CELEBRATION_MS, SeasonCelebration } from './season-celebration';

describe('SeasonCelebration', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const render = (key: 'newYear' | null) => {
    TestBed.configureTestingModule({ providers: [fakeSeason(key, 'Feliz 2027')] });
    const fixture = TestBed.createComponent(SeasonCelebration);
    fixture.detectChanges();
    const stage = () =>
      (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
        '[data-testid="season-celebration"]',
      );
    const advance = async (ms: number) => {
      await vi.advanceTimersByTimeAsync(ms);
      fixture.detectChanges();
    };
    return { stage, advance, season: TestBed.inject(SeasonService) };
  };

  it('plays on a tap with its canvas and the greeting for screen readers, then goes away', async () => {
    const { stage, advance, season } = render('newYear');
    expect(stage()).toBeNull();
    season.celebrate();
    await advance(10);
    expect(stage()?.querySelector('canvas')?.getAttribute('aria-hidden')).toBe('true');
    expect(stage()?.querySelector('[role="status"]')?.textContent).toContain('Feliz 2027');
    await advance(CELEBRATION_MS);
    expect(stage()).toBeNull();
  });

  it('a second tap starts it over', async () => {
    const { stage, advance, season } = render('newYear');
    season.celebrate();
    await advance(10);
    const first = stage()?.dataset['run'];
    await advance(3000);
    season.celebrate();
    await advance(10);
    expect(stage()?.dataset['run']).not.toBe(first);
    await advance(CELEBRATION_MS - 1000);
    expect(stage()).not.toBeNull();
  });

  it('shows nothing without a season', async () => {
    const { stage, advance, season } = render(null);
    season.celebrate();
    await advance(10);
    expect(stage()).toBeNull();
  });
});
