import { TestBed } from '@angular/core/testing';
import { fakeSeason } from '../../core/season/testing';
import { SeasonLights, bulbColors, lightItems, lightsSvg } from './season-lights';

describe('SeasonLights', () => {
  const render = (key: 'bolivia' | null) => {
    TestBed.configureTestingModule({ providers: [fakeSeason(key)] });
    const fixture = TestBed.createComponent(SeasonLights);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  it('hangs the date’s flags between pennants, without poles', () => {
    const items = lightItems(['bolivia']);
    expect(items.some((i) => i.includes('#f9e300') && i.includes('scale(.47)'))).toBe(true);
    expect(items.join('')).not.toContain('V46');
  });

  it('hangs the date’s pieces when it has no flag', () => {
    expect(lightItems(['valentine']).join('')).toContain('scale(.5)');
  });

  it('swings the pieces unless motion is reduced', () => {
    expect(lightsSvg(['bolivia'], false)).toContain('animateTransform');
    expect(lightsSvg(['bolivia'], true)).not.toContain('animateTransform');
  });

  it('lights each date in its colors', () => {
    expect(bulbColors(['christmas'])).toContain('#2ee66b');
    expect(bulbColors(['bolivia'])).toEqual(['#d52b1e', '#f9e300', '#007934']);
  });

  it('shows only while a season is on', () => {
    expect(render('bolivia').querySelector('[data-testid="season-lights"] .glass')).not.toBeNull();
    TestBed.resetTestingModule();
    expect(render(null).querySelector('[data-testid="season-lights"]')).toBeNull();
  });
});
