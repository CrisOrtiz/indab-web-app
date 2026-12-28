import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { TradeShareDialog } from './trade-share-dialog';
import { ShareImage, TradeShareService } from './trade-share.service';

const image = (url = 'blob:share'): ShareImage => ({
  blob: new Blob(['png'], { type: 'image/png' }),
  url,
  name: 'indab-XAUUSD-20261222-2140.png',
  title: 'Imagen de la operación de XAUUSD',
});

describe('TradeShareDialog', () => {
  const shares = {
    canShare: vi.fn(() => true),
    share: vi.fn(async () => 'shared' as const),
    download: vi.fn(),
    release: vi.fn(),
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

  beforeEach(() => Object.values(shares).forEach((fn) => fn.mockClear()));

  it('opens at once, then shows the picture with Share and Download', async () => {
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
    el.querySelector<HTMLButtonElement>('[data-testid="trade-share-send"]')!.click();
    expect(shares.share).toHaveBeenCalledWith(img);
    el.querySelector<HTMLButtonElement>('[data-testid="trade-share-download"]')!.click();
    expect(shares.download).toHaveBeenCalledWith(img);
  });

  it('says so when the picture could not be made', async () => {
    const { fixture, el } = await render();
    await fixture.componentInstance.open(Promise.reject(new Error('canvas')));
    fixture.detectChanges();
    expect(el.querySelector('[role="alert"]')!.textContent).toContain('No se pudo crear la imagen');
    expect(el.querySelector('[data-testid="trade-share-download"]')).toBeNull();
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
