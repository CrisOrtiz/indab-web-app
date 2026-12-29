import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, vi } from 'vitest';
import { SeasonService } from '../../core/season/season.service';
import { fakeSeason } from '../../core/season/testing';
import { CELEBRATION_MS, SeasonCelebration } from './season-celebration';

describe('SeasonCelebration', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const render = (key: 'newYear' | 'valentine') => {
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
    return { fixture, stage, advance, season: TestBed.inject(SeasonService) };
  };

  it('plays the season with its pieces and greeting when tapped, then goes away', async () => {
    const { stage, advance, season } = render('newYear');
    expect(stage()).toBeNull();
    season.celebrate();
    await advance(10);
    expect(stage()?.textContent).toContain('Feliz 2027');
    // New Year has fireworks and its own pieces (glasses).
    expect(stage()?.querySelectorAll('.burst').length).toBeGreaterThan(0);
    expect(stage()?.querySelectorAll('svg.flyer').length).toBeGreaterThan(0);
    expect(stage()?.getAttribute('aria-hidden')).toBe('true');
    await advance(CELEBRATION_MS);
    expect(stage()).toBeNull();
  });

  it('sends hearts up on Valentine’s Day, without fireworks', async () => {
    const { stage, advance, season } = render('valentine');
    season.celebrate();
    await advance(10);
    expect(stage()?.classList).toContain('rise');
    expect(stage()?.querySelectorAll('.burst').length).toBe(0);
    expect(stage()?.querySelectorAll('svg.flyer').length).toBe(22);
  });
});
