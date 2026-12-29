import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { quietFeatureFlags } from '../../../core/features/testing';
import { SuperadminFeatures } from './superadmin-features';

describe('SuperadminFeatures', () => {
  const people = [
    { uid: 'ana', name: 'Ana Pérez', email: 'ana@x.com', role: 'student' },
    { uid: 'luis', name: 'Luis Rojas', email: 'luis@x.com', role: 'trainer' },
    { uid: 'eva', name: 'Eva Mamani', email: 'eva@x.com', role: 'student' },
  ];
  const render = async (
    quiet = quietFeatureFlags({ trade: 'admins' }, 'superadmin', { trade: ['luis'] }, people),
  ) => {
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
      'INDAB Bot',
      'Velas en tiempo real',
      'Fondeos en tiempo real',
    ]);
    expect(pressed(row(el, 'Práctica de trading'))).toBe('Todos');
    // The bot starts closed to everyone but the superadmin until they open it.
    expect(pressed(row(el, 'INDAB Bot'))).toBe('Solo superadmin');
    // Real-time candles start open to everyone with Operar (Cris, 2026-12-29).
    expect(pressed(row(el, 'Velas en tiempo real'))).toBe('Todos');
    // Fondeos in real time starts for the superadmin only (Cris, 2026-12-29).
    expect(pressed(row(el, 'Fondeos en tiempo real'))).toBe('Solo superadmin');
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

  it('offers the superadmin-only mode', async () => {
    const { el, quiet, stable } = await render();
    const setMode = vi.spyOn(quiet.service, 'setMode');
    const ai = row(el, 'Preguntar a la IA');
    expect([...ai.querySelectorAll('.options button')].map((b) => b.textContent?.trim())).toEqual([
      'Todos',
      'Equipo',
      'Solo admins',
      'Solo superadmin',
    ]);
    button(ai, 'Solo superadmin').click();
    await stable();
    expect(setMode).toHaveBeenCalledWith('chartAi', 'superadmin');
    expect(ai.textContent).toContain('los demás administradores tampoco la ven');
  });

  it('names the testers already picked and removes one', async () => {
    const { el, quiet, stable } = await render();
    await stable();
    const trade = row(el, 'Operar');
    expect([...trade.querySelectorAll('.chip span')].map((s) => s.textContent)).toEqual([
      'Luis Rojas',
    ]);
    expect(row(el, 'Ranking').querySelector('.none')?.textContent).toBe('Nadie más.');
    const setTesters = vi.spyOn(quiet.service, 'setTesters');
    (trade.querySelector('[aria-label="Quitar a Luis Rojas"]') as HTMLButtonElement).click();
    await stable();
    expect(setTesters).toHaveBeenCalledWith('trade', []);
    expect(el.querySelector('.message')?.textContent).toContain('Luis Rojas ya no prueba Operar.');
  });

  it('searches people and adds a tester', async () => {
    const { el, quiet, stable } = await render();
    const setTesters = vi.spyOn(quiet.service, 'setTesters');
    const trade = row(el, 'Operar');
    button(trade, '+ Agregar persona').click();
    await stable();
    const names = () => [...trade.querySelectorAll('.results .name')].map((n) => n.textContent);
    // Luis already tests it.
    expect(names()).toEqual(['Ana Pérez', 'Eva Mamani']);
    const input = trade.querySelector('input[type="search"]') as HTMLInputElement;
    input.value = 'eva@';
    input.dispatchEvent(new Event('input'));
    await stable();
    expect(names()).toEqual(['Eva Mamani']);
    (trade.querySelector('.results button') as HTMLButtonElement).click();
    await stable();
    expect(setTesters).toHaveBeenCalledWith('trade', ['luis', 'eva']);
    expect(el.querySelector('.message')?.textContent).toContain(
      'Eva Mamani ahora puede probar Operar.',
    );
    expect([...trade.querySelectorAll('.chip span')].map((s) => s.textContent)).toEqual([
      'Luis Rojas',
      'Eva Mamani',
    ]);
  });
});
