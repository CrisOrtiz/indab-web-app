import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { EvaluationService } from '../../evaluations/evaluation.service';
import { AppErrors } from './app-errors';
import { AppErrorEntry, AppErrorsService } from './app-errors.service';

const AT = Date.UTC(2026, 11, 11, 15);

const entries: AppErrorEntry[] = [
  {
    id: 's',
    uid: 'ana',
    source: 'server',
    message: 'INTERNAL',
    detail: '',
    url: '/academy/trade',
    fn: 'trade',
    code: 'internal',
    version: '1.5.24',
    agent: 'Safari',
    at: AT + 1000,
  },
  {
    id: 'a',
    uid: 'luis',
    source: 'app',
    message: 'TypeError: x is undefined',
    detail: 'at x (main.js:1:1)',
    url: '/academy/practice',
    version: '1.5.24',
    agent: 'Chrome',
    at: AT,
  },
];

describe('AppErrors', () => {
  const page = vi.fn();
  const remove = vi.fn(async () => undefined);
  const removeAll = vi.fn(async () => undefined);

  const render = async () => {
    page.mockReset();
    page.mockResolvedValue({ items: entries, last: undefined, hasMore: false });
    remove.mockClear();
    removeAll.mockClear();
    TestBed.configureTestingModule({
      imports: [AppErrors],
      providers: [
        provideRouter([]),
        { provide: AppErrorsService, useValue: { page, remove, removeAll } },
        {
          provide: EvaluationService,
          useValue: {
            assignable: async () => [{ uid: 'ana', name: 'Ana', email: 'ana@indab.test' }],
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(AppErrors);
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    return { fixture, el, stable: () => fixture.whenStable() };
  };

  it('shows the newest errors with who, where and the server function', async () => {
    const { el } = await render();
    expect(page).toHaveBeenCalledWith('', 50, undefined);
    const items = el.querySelectorAll('[data-testid="app-errors"] li');
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain('Servidor');
    expect(items[0].textContent).toContain('Función trade (internal)');
    expect(items[0].textContent).toContain('Ana · ana@indab.test');
    expect(items[1].textContent).toContain('TypeError: x is undefined');
    expect(items[1].textContent).toContain('/academy/practice');
    expect(items[1].querySelector('pre')?.textContent).toContain('main.js');
    expect(items[1].textContent).toContain('luis');
  });

  it('filters by source and refreshes only on click', async () => {
    const { el, stable } = await render();
    expect(page).toHaveBeenCalledTimes(1);
    const select = el.querySelector('[data-testid="app-errors-source"]') as HTMLSelectElement;
    select.value = 'server';
    select.dispatchEvent(new Event('change'));
    await stable();
    expect(page).toHaveBeenLastCalledWith('server', 50, undefined);
    const refresh = [...el.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Actualizar',
    )!;
    refresh.click();
    await stable();
    expect(page).toHaveBeenCalledTimes(3);
  });

  it('deletes one entry', async () => {
    const { el, stable } = await render();
    (el.querySelector('button[aria-label="Borrar: INTERNAL"]') as HTMLButtonElement).click();
    await stable();
    expect(remove).toHaveBeenCalledWith('s');
    expect(el.querySelector('.message')?.textContent).toContain('Se borró 1 error.');
  });

  it('says so when there is nothing logged', async () => {
    page.mockResolvedValue({ items: [], last: undefined, hasMore: false });
    TestBed.configureTestingModule({
      imports: [AppErrors],
      providers: [
        provideRouter([]),
        { provide: AppErrorsService, useValue: { page, remove, removeAll } },
        { provide: EvaluationService, useValue: { assignable: async () => [] } },
      ],
    });
    const fixture = TestBed.createComponent(AppErrors);
    await fixture.whenStable();
    expect(fixture.nativeElement.textContent).toContain('No hay errores registrados.');
  });
});
