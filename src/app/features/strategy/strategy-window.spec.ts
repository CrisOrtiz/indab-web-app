import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { AuthService } from '../../core/auth/auth.service';
import type { StrategySource } from '../../core/models/strategy';
import { StrategyWindow } from './strategy-window';
import { StrategyService } from './strategy.service';

const source = (over: Partial<StrategySource> = {}): StrategySource => ({
  id: 's1',
  title: 'Mi plan',
  kind: 'pdf',
  text: '[page 1] Solo Nueva York',
  pages: 6,
  enabled: true,
  status: 'ready',
  summary: 'Smart Money en oro.',
  rules: [{ text: 'Solo Nueva York', page: 3 }],
  ...over,
});

async function setup(own: StrategySource[] = [source()], admin = false) {
  const strategy = {
    list: vi.fn(async (official?: boolean) =>
      official ? [source({ id: 'i1', title: 'Riesgo INDAB' })] : own,
    ),
    useOfficial: vi.fn(async () => true),
    setUseOfficial: vi.fn(async () => {}),
    add: vi.fn(async () => 's2'),
    digest: vi.fn(async () => ({})),
    update: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
  };
  TestBed.configureTestingModule({
    imports: [StrategyWindow],
    providers: [
      { provide: StrategyService, useValue: strategy },
      { provide: AuthService, useValue: { isAdmin: signal(admin) } },
    ],
  });
  const fixture = TestBed.createComponent(StrategyWindow);
  await fixture.whenStable();
  const el = fixture.nativeElement as HTMLElement;
  const button = (text: string) =>
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;
  return { fixture, el, strategy, button };
}

describe('StrategyWindow', () => {
  it("lists the user's sources and INDAB's, and shows one's summary and rules", async () => {
    const { fixture, el } = await setup();
    const items = el.querySelectorAll('[data-testid="strategy-source"]');
    expect(items).toHaveLength(1);
    expect(items[0].textContent).toContain('PDF · 6 págs. · 1 regla');
    expect(el.textContent).toContain('1 de 5 fuentes');
    expect(el.textContent).toContain('Riesgo INDAB');
    items[0].querySelector<HTMLButtonElement>('.src-open')!.click();
    await fixture.whenStable();
    expect(el.querySelector('[data-testid="strategy-summary"]')!.textContent).toContain(
      'Smart Money en oro.',
    );
    expect(el.querySelector<HTMLTextAreaElement>('.rule textarea')!.value).toBe('Solo Nueva York');
    expect(el.textContent).toContain('pág. 3');
  });

  it('adds a note, then asks the AI for its summary and rules', async () => {
    const { fixture, el, strategy, button } = await setup();
    el.querySelector<HTMLButtonElement>('[data-testid="strategy-add-note"]')!.click();
    await fixture.whenStable();
    const form = el.querySelector('[data-testid="strategy-form"]')!;
    const title = form.querySelector('input')!;
    title.value = 'Reglas de RSI';
    title.dispatchEvent(new Event('input'));
    const text = form.querySelector('textarea')!;
    text.value = 'Divergencia en 15m';
    text.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    button('Guardar fuente').click();
    await fixture.whenStable();
    expect(strategy.add).toHaveBeenCalledWith(
      { title: 'Reglas de RSI', kind: 'note', text: 'Divergencia en 15m', pages: 0 },
      ['s1'],
      false,
    );
    expect(strategy.digest).toHaveBeenCalledWith('s2', 'es', false);
  });

  it('turns a source off, edits its rules and deletes it after confirming', async () => {
    const { fixture, el, strategy, button } = await setup();
    el.querySelector<HTMLInputElement>('[data-testid="strategy-source"] .cb')!.click();
    await fixture.whenStable();
    expect(strategy.update).toHaveBeenCalledWith('s1', { enabled: false }, false);
    el.querySelector<HTMLButtonElement>('.src-open')!.click();
    await fixture.whenStable();
    button('+ Agregar regla').click();
    await fixture.whenStable();
    const rules = el.querySelectorAll<HTMLTextAreaElement>('.rule textarea');
    rules[1].value = 'Riesgo 1%';
    rules[1].dispatchEvent(new Event('input'));
    await fixture.whenStable();
    el.querySelector<HTMLButtonElement>('[data-testid="strategy-save-rules"]')!.click();
    await fixture.whenStable();
    expect(strategy.update).toHaveBeenLastCalledWith(
      's1',
      {
        rules: [
          { text: 'Solo Nueva York', page: 3 },
          { text: 'Riesgo 1%', page: null },
        ],
      },
      false,
    );
    button('Borrar fuente').click();
    await fixture.whenStable();
    button('Sí, borrar').click();
    await fixture.whenStable();
    expect(strategy.remove).toHaveBeenCalledWith('s1', false);
    expect(el.querySelectorAll('[data-testid="strategy-source"]')).toHaveLength(0);
  });

  it("refuses a sixth source and turns INDAB's sources off for the AI", async () => {
    const five = ['s1', 's2', 's3', 's4', 's5'].map((id) => source({ id }));
    const { fixture, el, strategy } = await setup(five);
    el.querySelector<HTMLButtonElement>('[data-testid="strategy-add-text"]')!.click();
    await fixture.whenStable();
    expect(el.querySelector('[role="alert"]')!.textContent).toContain('Ya tienes 5 fuentes');
    el.querySelector<HTMLInputElement>('[data-testid="strategy-use-official"]')!.click();
    await fixture.whenStable();
    expect(strategy.setUseOfficial).toHaveBeenCalledWith(false);
    let counts: unknown = null;
    fixture.componentInstance.closed.subscribe((c) => (counts = c));
    el.querySelector<HTMLButtonElement>('.close')!.click();
    expect(counts).toEqual({ own: 5, official: 0 });
  });

  it('lets only admins add INDAB sources', async () => {
    expect((await setup()).el.textContent).not.toContain('Agregar fuente oficial');
    TestBed.resetTestingModule();
    expect((await setup([], true)).el.textContent).toContain('Agregar fuente oficial');
  });
});
