import { TestBed } from '@angular/core/testing';
import { I18n } from '../../core/i18n/i18n.service';
import { APP_VERSION, RELEASES } from '../../core/version/version';
import { Changelog } from './changelog';

describe('Changelog', () => {
  const render = async () => {
    const fixture = TestBed.createComponent(Changelog);
    await fixture.whenStable();
    return fixture;
  };

  it('lists every milestone, newest first, marking the current version', async () => {
    const el = (await render()).nativeElement as HTMLElement;
    expect(el.querySelector('h1')?.textContent).toBe('Novedades');
    const items = [...el.querySelectorAll('li')];
    expect(items.length).toBe(RELEASES.length);
    expect(items[0].querySelector('h2')?.textContent).toBe(`Versión ${APP_VERSION}`);
    expect(items[0].classList).toContain('current');
    expect(items[0].querySelector('.badge')?.textContent).toBe('Versión actual');
    expect(items.at(-1)?.querySelector('h2')?.textContent).toBe('Versión 0.1.0');
    expect(items.at(-1)?.querySelector('time')?.getAttribute('datetime')).toBe('2026-10-22');
    expect(el.querySelectorAll('.badge').length).toBe(1);
  });

  it('shows milestone dates as the calendar day, whatever the time zone', async () => {
    const el = (await render()).nativeElement as HTMLElement;
    const first = [...el.querySelectorAll('time')].at(-1);
    expect(first?.textContent).toContain('22');
  });

  it('follows the chosen language', async () => {
    const fixture = await render();
    await TestBed.inject(I18n).use('pt-BR', false);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('h1')?.textContent).toBe('Novidades');
    expect(el.textContent).toContain('Primeira geração de alunos');
  });
});
