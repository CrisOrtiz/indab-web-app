import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { TradeShareDialog } from './trade-share-dialog';
import { ShareImage, TradeShareService } from './trade-share.service';
import type { ShareCard, ShareMode } from './trade-share';

const image = (url = 'blob:share', mode: ShareMode = 'money', balance = 1000): ShareImage => ({
  blob: new Blob(['png'], { type: 'image/png' }),
  url,
  name: 'indab-XAUUSD-20261222-2140.png',
  title: 'Imagen de la operación de XAUUSD',
  card: { symbol: 'XAUUSD', mode, balance } as ShareCard,
});

describe('TradeShareDialog', () => {
  const shares = {
    share: vi.fn(async () => 'shared' as const),
    release: vi.fn(),
    saveMode: vi.fn(),
    redraw: vi.fn(async (img: ShareImage, mode: ShareMode) =>
      image(`blob:${mode}`, mode, img.card.balance ?? 0),
    ),
  };
  const render = async () => {
    TestBed.configureTestingModule({
      imports: [TradeShareDialog],
      providers: [{ provide: TradeShareService, useValue: shares }],
    });
    const fixture = TestBed.createComponent(TradeShareDialog);
    await fixture.whenStable();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  };
  const mode = (el: HTMLElement, m: ShareMode) =>
    el.querySelector<HTMLButtonElement>(`[data-testid="trade-share-mode-${m}"]`)!;

  beforeEach(() => Object.values(shares).forEach((fn) => fn.mockClear()));

  it('opens at once, then shows the picture with Share and no Download button', async () => {
    const { fixture, el } = await render();
    let done!: (img: ShareImage) => void;
    const opened = fixture.componentInstance.open(new Promise((resolve) => (done = resolve)));
    fixture.detectChanges();
    expect(el.querySelector('dialog')!.hasAttribute('open')).toBe(true);
    expect(el.textContent).toContain('Preparando la imagen');
    expect(el.textContent).toContain('no muestra tu número de cuenta ni tu saldo');
    const img = image();
    done(img);
    await opened;
    fixture.detectChanges();
    expect(el.querySelector('img')!.getAttribute('src')).toBe('blob:share');
    // The share sheet already offers saving it (Cris, 2026-12-28).
    expect(el.querySelector('[data-testid="trade-share-download"]')).toBeNull();
    el.querySelector<HTMLButtonElement>('[data-testid="trade-share-send"]')!.click();
    expect(shares.share).toHaveBeenCalledWith(img);
  });

  it('draws it again as amount, percent or both, and keeps the pick', async () => {
    const { fixture, el } = await render();
    const first = image();
    await fixture.componentInstance.open(Promise.resolve(first));
    fixture.detectChanges();
    expect(mode(el, 'money').getAttribute('aria-pressed')).toBe('true');
    mode(el, 'percent').click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(shares.saveMode).toHaveBeenCalledWith('percent');
    expect(shares.redraw).toHaveBeenCalledWith(first, 'percent');
    expect(shares.release).toHaveBeenCalledWith(first);
    expect(el.querySelector('img')!.getAttribute('src')).toBe('blob:percent');
    expect(mode(el, 'percent').getAttribute('aria-pressed')).toBe('true');
    mode(el, 'both').click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.textContent).toContain('se puede calcular tu saldo');
  });

  it('offers only the amount when the balance is unknown', async () => {
    const { fixture, el } = await render();
    await fixture.componentInstance.open(Promise.resolve(image('blob:share', 'money', 0)));
    fixture.detectChanges();
    expect(mode(el, 'money').disabled).toBe(false);
    expect(mode(el, 'percent').disabled).toBe(true);
    expect(mode(el, 'both').disabled).toBe(true);
    expect(el.textContent).toContain('Sin el saldo de la cuenta');
  });

  it('says so when the picture could not be made', async () => {
    const { fixture, el } = await render();
    await fixture.componentInstance.open(Promise.reject(new Error('canvas')));
    fixture.detectChanges();
    expect(el.querySelector('[role="alert"]')!.textContent).toContain('No se pudo crear la imagen');
    expect(el.querySelector('[data-testid="trade-share-send"]')).toBeNull();
  });

  it('frees the picture on close, and drops one that arrives after it', async () => {
    const { fixture, el } = await render();
    const img = image();
    await fixture.componentInstance.open(Promise.resolve(img));
    fixture.detectChanges();
    [...el.querySelectorAll('button')].find((b) => b.textContent!.includes('Cerrar'))!.click();
    expect(shares.release).toHaveBeenCalledWith(img);
    expect(el.querySelector('dialog')!.hasAttribute('open')).toBe(false);

    let late!: (img: ShareImage) => void;
    const opened = fixture.componentInstance.open(new Promise((resolve) => (late = resolve)));
    [...el.querySelectorAll('button')].find((b) => b.textContent!.includes('Cerrar'))!.click();
    const stale = image('blob:late');
    late(stale);
    await opened;
    expect(shares.release).toHaveBeenCalledWith(stale);
  });
});
