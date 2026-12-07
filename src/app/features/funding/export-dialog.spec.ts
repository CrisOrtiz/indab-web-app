import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../core/auth/auth.service';
import { ExportDialog } from './export-dialog';
import { fundingAccount } from './testing';

describe('ExportDialog', () => {
  const auth = {
    user: signal({ uid: 'ana' }),
    profile: signal({ displayName: 'Ana Pérez' }),
  };
  let saved: { name: string }[];

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-07T15:00:00Z'));
    saved = [];
    // Catch the download instead of navigating.
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => 'blob:x');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      saved.push({ name: this.download });
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const render = async () => {
    TestBed.configureTestingModule({
      imports: [ExportDialog],
      providers: [{ provide: AuthService, useValue: auth }],
    });
    const fixture = TestBed.createComponent(ExportDialog);
    await fixture.whenStable();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  };
  const button = (el: HTMLElement, text: string) =>
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;
  const accounts = [
    fundingAccount(),
    fundingAccount({ id: 'a2', name: 'Pepperstone propia', firm: 'Pepperstone', days: {} }),
  ];

  it('opens with every account ticked and the last months as the period', async () => {
    const { fixture, el } = await render();
    fixture.componentInstance.open(accounts);
    fixture.detectChanges();
    expect(el.querySelector('dialog')?.hasAttribute('open')).toBe(true);
    const boxes = el.querySelectorAll<HTMLInputElement>('.choice input');
    expect([...boxes].map((b) => b.checked)).toEqual([true, true]);
    const [from, to] = el.querySelectorAll<HTMLSelectElement>('.block select');
    expect(to.value).toBe('2026-12');
    expect(from.value).toBe('2026-11');
    expect([...to.options].map((o) => o.value)).toEqual(['2026-12', '2026-11']);
    expect(el.querySelector<HTMLInputElement>('.block input[type=text]')?.value).toBe(
      'Reporte de fondeos',
    );
  });

  it('needs an account and a valid period', async () => {
    const { fixture, el } = await render();
    fixture.componentInstance.open(accounts, 'a2');
    fixture.detectChanges();
    const boxes = el.querySelectorAll<HTMLInputElement>('.choice input');
    expect([...boxes].map((b) => b.checked)).toEqual([false, true]);
    button(el, 'Ninguna').click();
    fixture.detectChanges();
    expect(el.textContent).toContain('Elige al menos una cuenta.');
    expect(button(el, 'Descargar Excel').disabled).toBe(true);
    const first = el.querySelector<HTMLInputElement>('.choice input')!;
    first.click();
    fixture.detectChanges();
    expect(first.checked).toBe(true);
    expect(el.textContent).not.toContain('Elige al menos una cuenta.');
    button(el, 'Todas').click();
    const [from, to] = el.querySelectorAll<HTMLSelectElement>('.block select');
    from.value = '2026-12';
    from.dispatchEvent(new Event('change'));
    to.value = '2026-11';
    to.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(el.textContent).toContain('anterior o igual');
    expect(button(el, 'Descargar PDF').disabled).toBe(true);
    expect(button(el, 'Descargar Excel').disabled).toBe(false);
  });

  it('downloads the Excel of the chosen account', async () => {
    const { fixture, el } = await render();
    fixture.componentInstance.open(accounts, 'a1');
    fixture.detectChanges();
    button(el, 'Descargar Excel').click();
    await vi.waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0].name).toBe('indab-fondeos-ftmo-10k-2026-12-07.xlsx');
  });

  it('downloads the PDF report of several accounts', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false })),
    );
    const { fixture, el } = await render();
    fixture.componentInstance.open(accounts);
    fixture.detectChanges();
    button(el, 'Descargar PDF').click();
    await vi.waitFor(() => expect(saved).toHaveLength(1), { timeout: 5000 });
    expect(saved[0].name).toBe('indab-fondeos-2026-12-07.pdf');
    fixture.detectChanges();
    expect(el.querySelector('.message')).toBeNull();
    vi.unstubAllGlobals();
  });

  it('offers a report for an investor only when the accounts have investors', async () => {
    const { fixture, el } = await render();
    fixture.componentInstance.open([fundingAccount()]);
    fixture.detectChanges();
    const radios = el.querySelectorAll<HTMLInputElement>('input[name="report-kind"]');
    expect(radios[0].checked).toBe(true);
    expect(radios[1].disabled).toBe(true);
    expect(el.textContent).toContain('todavía no tienen inversores');
  });

  it('makes a report for one investor with only what concerns them', async () => {
    const { fixture, el } = await render();
    fixture.componentInstance.open([
      fundingAccount({
        sources: [
          { id: 's1', name: 'Luis', amount: 4000, mode: 'fixed', pct: 3 },
          { id: 's2', name: 'María', amount: 3000, mode: 'profit', pct: 50 },
        ],
      }),
      fundingAccount({ id: 'a2', name: 'Otra', days: {} }),
    ]);
    fixture.detectChanges();
    expect(el.textContent).not.toContain('Sus depósitos, pagos y cash out');
    const radios = el.querySelectorAll<HTMLInputElement>('input[name="report-kind"]');
    radios[1].click();
    fixture.detectChanges();
    const select = el.querySelector<HTMLSelectElement>('.block select')!;
    expect([...select.options].map((o) => o.textContent?.trim())).toEqual(['Luis', 'María']);
    select.value = 'María';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(el.textContent).toContain('No ve el rendimiento de la cuenta');
    const prepared = el.querySelectorAll<HTMLInputElement>('.block input[type=text]')[1];
    expect(prepared.value).toBe('María');
    // Only her sections, named for her.
    const checks = [...el.querySelectorAll<HTMLLabelElement>('.check')].map((c) =>
      c.textContent!.trim(),
    );
    expect(checks).toContain('Su rendimiento por mes');
    expect(checks).toContain('Sus depósitos, pagos y cash out');
    for (const hidden of ['Resumen general', 'Gráfico del saldo', 'Detalle diario']) {
      expect(checks).not.toContain(hidden);
    }

    // Unticking her only account goes back to the general report.
    el.querySelector<HTMLInputElement>('.choice input')!.click();
    fixture.detectChanges();
    expect(radios[0].checked).toBe(true);
    expect(el.textContent).not.toContain('No ve el rendimiento de la cuenta');
  });
});
