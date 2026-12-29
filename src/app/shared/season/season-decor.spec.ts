import { TestBed } from '@angular/core/testing';
import { fakeSeason } from '../../core/season/testing';
import { SeasonGarland } from './season-decor';

describe('SeasonGarland', () => {
  const render = (key: 'christmas' | null) => {
    TestBed.configureTestingModule({ providers: [fakeSeason(key)] });
    const fixture = TestBed.createComponent(SeasonGarland);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  it('hangs the season’s pieces on a repeating tile, hidden from screen readers', () => {
    const el = render('christmas');
    const svg = el.querySelector('[data-testid="season-garland"]');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.querySelector('pattern')?.innerHTML).toContain('ellipse');
  });

  it('shows nothing outside a season', () => {
    expect(render(null).querySelector('svg')).toBeNull();
  });
});
