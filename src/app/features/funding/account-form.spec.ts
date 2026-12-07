import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { AccountForm, formState, parseForm } from './account-form';
import { FundingService } from './funding.service';
import { fakeFundingService, fundingAccount } from './testing';

describe('AccountForm', () => {
  let service: ReturnType<typeof fakeFundingService>;

  const render = async () => {
    service = fakeFundingService();
    TestBed.configureTestingModule({
      imports: [AccountForm],
      providers: [{ provide: FundingService, useValue: service }],
    });
    const fixture = TestBed.createComponent(AccountForm);
    await fixture.whenStable();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  };

  const type = (el: HTMLElement, label: string, value: string) => {
    const field = [...el.querySelectorAll('label.field')].find((l) =>
      l.querySelector('span')?.textContent?.includes(label),
    )!;
    const input = field.querySelector<HTMLInputElement>('input')!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  };

  it('starts a new account with the usual prop-firm rules', () => {
    expect(formState(null, '2026-12-04')).toMatchObject({
      startDate: '2026-12-04',
      monthlyGoalPct: '10',
      dailyLossPct: '5',
      maxDrawdownPct: '10',
      visibleToMentors: true,
    });
    expect(formState(fundingAccount({ dailyLossPct: null }), 'x').dailyLossPct).toBe('');
  });

  it('checks the fields and leaves empty limits out', () => {
    const state = formState(null, '2026-12-04');
    const bad = parseForm({ ...state, name: ' ', size: '0', monthlyGoalPct: '120' });
    expect('errors' in bad && [...bad.errors]).toEqual(['name', 'size', 'monthlyGoalPct']);
    const good = parseForm({ ...state, name: ' Mi cuenta ', size: '5000', dailyLossPct: '' });
    expect('input' in good && good.input).toMatchObject({
      name: 'Mi cuenta',
      size: 5000,
      dailyLossPct: null,
      profitTargetPct: 10,
    });
    const funded = parseForm({ ...state, name: 'X', size: '1', kind: 'funded' });
    expect('input' in funded && funded.input.profitTargetPct).toBeNull();
  });

  it('creates an account from the dialog', async () => {
    const { fixture, el } = await render();
    const saved = vi.fn();
    fixture.componentInstance.saved.subscribe(saved);
    fixture.componentInstance.open();
    fixture.detectChanges();
    expect(el.querySelector('dialog')?.hasAttribute('open')).toBe(true);

    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    expect(el.textContent).toContain('Ponle un nombre para reconocerla.');
    expect(service.save).not.toHaveBeenCalled();

    type(el, 'Nombre o número', 'FTMO 100K');
    type(el, 'Tamaño de la cuenta', '100000');
    fixture.detectChanges();
    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    expect(service.save).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'FTMO 100K', size: 100000, monthlyGoalPct: 10 }),
      undefined,
    );
    expect(saved).toHaveBeenCalledWith('new-id');
    expect(el.querySelector('dialog')?.hasAttribute('open')).toBe(false);
  });

  it('edits an account, with its status, and shows a failed save', async () => {
    const { fixture, el } = await render();
    fixture.componentInstance.open(fundingAccount());
    fixture.detectChanges();
    expect(el.querySelector('dialog h2')?.textContent).toContain('Editar cuenta');
    expect(el.querySelector('select')).not.toBeNull();
    service.save.mockRejectedValueOnce(new Error('denied'));
    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(service.save).toHaveBeenCalledWith(expect.objectContaining({ name: 'FTMO 10K' }), 'a1');
    expect(el.textContent).toContain('No se pudo guardar la cuenta');
  });

  it('hides the phase target outside evaluations and explains the drawdown type', async () => {
    const { fixture, el } = await render();
    fixture.componentInstance.open();
    fixture.detectChanges();
    expect(el.textContent).toContain('Objetivo de la fase');
    expect(el.textContent).toContain('El piso no se mueve');
    const funded = el.querySelector<HTMLInputElement>('input[name="kind"][value="funded"]')!;
    funded.dispatchEvent(new Event('change'));
    el.querySelector<HTMLInputElement>(
      'input[name="drawdownMode"][value="trailing"]',
    )!.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(el.textContent).not.toContain('Objetivo de la fase');
    expect(el.textContent).toContain('El piso sube con tu saldo más alto');
  });

  it('checks capital sources against the account size', () => {
    const state = { ...formState(null, '2026-12-04'), name: 'Cuenta', size: '10000' };
    const row = { id: 'a', name: 'Juan', amount: '5000', mode: 'fixed' as const, pct: '5' };
    const good = parseForm({ ...state, sources: [row] });
    expect('input' in good && good.input.sources).toEqual([
      { id: 'a', name: 'Juan', amount: 5000, mode: 'fixed', pct: 5 },
    ]);
    const unnamed = parseForm({ ...state, sources: [{ ...row, name: ' ' }] });
    expect('errors' in unnamed && [...unnamed.errors]).toEqual(['sources']);
    const badPct = parseForm({ ...state, sources: [{ ...row, pct: '150' }] });
    expect('errors' in badPct && [...badPct.errors]).toEqual(['sources']);
    const tooMuch = parseForm({ ...state, sources: [row, { ...row, id: 'b', amount: '6000' }] });
    expect('errors' in tooMuch && [...tooMuch.errors]).toEqual(['sourcesTotal']);
    expect(
      formState(fundingAccount({ sources: [(good as any).input.sources[0]] }), 'x').sources,
    ).toEqual([row]);
  });

  it('shows each saved investor with its own return type', async () => {
    const { fixture, el } = await render();
    fixture.componentInstance.open(
      fundingAccount({
        sources: [
          { id: 'a', name: 'Juan', amount: 5000, mode: 'fixed', pct: 3 },
          { id: 'b', name: 'María', amount: 3000, mode: 'profit', pct: 50 },
        ],
      }),
    );
    fixture.detectChanges();
    const modes = [...el.querySelectorAll<HTMLSelectElement>('.source select')].map((s) => s.value);
    expect(modes).toEqual(['fixed', 'profit']);
  });

  it('adds and removes investors in the dialog', async () => {
    const { fixture, el } = await render();
    fixture.componentInstance.open(fundingAccount());
    fixture.detectChanges();
    const button = (text: string) =>
      [...el.querySelectorAll('button')].find((b) => b.textContent?.includes(text))!;
    button('Agregar inversor').click();
    fixture.detectChanges();
    expect(el.querySelectorAll('.source').length).toBe(1);
    type(el, 'Inversor', 'Juan');
    type(el, 'Aporte (USD)', '4000');
    const mode = el.querySelector<HTMLSelectElement>('.source select')!;
    mode.value = 'profit';
    mode.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(el.textContent).toContain('% de la ganancia');
    type(el, '% de la ganancia', '40');
    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    expect(service.save).toHaveBeenCalledWith(
      expect.objectContaining({
        sources: [expect.objectContaining({ name: 'Juan', amount: 4000, mode: 'profit', pct: 40 })],
      }),
      'a1',
    );
  });
});
