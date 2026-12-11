import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { quietFeatureFlags } from '../../../core/features/testing';
import { SuperadminFeatures } from './superadmin-features';

describe('SuperadminFeatures', () => {
  const render = async (quiet = quietFeatureFlags({ trade: 'admins' }, 'admin')) => {
    TestBed.configureTestingModule({
      imports: [SuperadminFeatures],
      providers: [provideRouter([]), ...quiet.providers],
    });
    const fixture = TestBed.createComponent(SuperadminFeatures);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    return { el, quiet, stable: () => fixture.whenStable() };
  };
  const row = (el: HTMLElement, title: string) =>
    [...el.querySelectorAll('li.feature')].find(
      (li) => li.querySelector('h2')?.textContent === title,
    )!;
  const pressed = (li: Element) => li.querySelector('[aria-pressed="true"]')?.textContent?.trim();
  const button = (li: Element, text: string) =>
    [...li.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;

  it('lists each feature with who sees it', async () => {
    const { el } = await render();
    expect(el.querySelector('h1')?.textContent).toBe('Funciones en desarrollo');
    const titles = [...el.querySelectorAll('li.feature h2')].map((h) => h.textContent);
    expect(titles).toEqual([
      'Material de estudio',
      'Práctica de trading',
      'Formularios de evaluación',
      'Ranking',
      'Fondeos',
      'Operar',
      'Preguntar a la IA',
      'Reseñas',
    ]);
    expect(pressed(row(el, 'Práctica de trading'))).toBe('Todos');
    expect(pressed(row(el, 'Operar'))).toBe('Solo admins');
    expect(row(el, 'Operar').textContent).toContain('Solo administradores (en desarrollo).');
    expect(row(el, 'Operar').querySelector('[role="group"]')?.getAttribute('aria-label')).toBe(
      'Quién ve: Operar',
    );
    expect(el.querySelector('a.back')?.getAttribute('href')).toBe('/superadmin');
  });

  it('saves a new mode at once and says so', async () => {
    const { el, quiet, stable } = await render();
    const setMode = vi.spyOn(quiet.service, 'setMode');
    const practice = row(el, 'Práctica de trading');
    button(practice, 'Equipo').click();
    await stable();
    expect(setMode).toHaveBeenCalledWith('practice', 'staff');
    expect(pressed(practice)).toBe('Equipo');
    expect(el.querySelector('.message')?.textContent).toContain(
      'Práctica de trading: ahora lo ve «Equipo».',
    );
  });

  it('reports a failed save', async () => {
    const { el, quiet, stable } = await render();
    vi.spyOn(quiet.service, 'setMode').mockRejectedValue(new Error('denied'));
    button(row(el, 'Ranking'), 'Solo admins').click();
    await stable();
    expect(el.querySelector('.message.error')?.textContent).toContain(
      'No se pudo guardar el cambio.',
    );
  });
});
