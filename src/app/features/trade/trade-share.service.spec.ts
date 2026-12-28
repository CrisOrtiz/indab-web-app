import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { TradeService } from './trade.service';
import { SHARE_MODE_KEY, ShareImage, TradeShareService } from './trade-share.service';
import type { ShareCard } from './trade-share';

const gold = {
  id: 41,
  name: 'XAUUSD',
  description: 'Gold vs US Dollar',
  digits: 2,
  pipPosition: 1,
  lotSize: 10_000,
  minVolume: 100,
  maxVolume: 1_000_000,
  stepVolume: 100,
};
const closed = {
  id: 1,
  positionId: 2,
  symbolId: 41,
  side: 'buy' as const,
  volume: 100,
  entry: 3594.35,
  exit: 3606.27,
  openedAt: Date.UTC(2026, 11, 22, 18, 16),
  closedAt: Date.UTC(2026, 11, 22, 21, 40),
  pnl: 8.84,
};

describe('TradeShareService', () => {
  const bars = vi.fn();
  const setup = () => {
    TestBed.configureTestingModule({
      providers: [{ provide: TradeService, useValue: { bars } }],
    });
    const service = TestBed.inject(TradeShareService);
    const render = vi
      .spyOn(service, 'render')
      .mockResolvedValue(new Blob(['png'], { type: 'image/png' }));
    return { service, render };
  };
  const image = (): ShareImage => ({
    blob: new Blob(['png'], { type: 'image/png' }),
    url: 'blob:share',
    name: 'indab-XAUUSD-20261222-2140.png',
    title: 'Imagen de la operación de XAUUSD',
    card: { symbol: 'XAUUSD', closedAt: closed.closedAt, mode: 'money' } as ShareCard,
  });

  beforeEach(() => {
    bars.mockReset();
    URL.createObjectURL = vi.fn(() => 'blob:share');
    URL.revokeObjectURL = vi.fn();
  });

  afterEach(() => {
    Reflect.deleteProperty(navigator, 'share');
    Reflect.deleteProperty(navigator, 'canShare');
  });

  it('reads the bars around the trade and draws its figures', async () => {
    bars.mockResolvedValue([
      { time: closed.openedAt / 1000, open: 1, high: 2, low: 0, close: 1 },
      // Far after the exit: left out of the chart.
      { time: closed.closedAt / 1000 + 86_400, open: 1, high: 2, low: 0, close: 1 },
    ]);
    const { service, render } = setup();
    const out = await service.prepare({
      account: 1001,
      trade: { ...closed, commission: -3.01, swap: -0.07 },
      symbol: gold,
      lots: 0.01,
      currency: 'USD',
      balance: 1000,
      mode: 'both',
    });
    expect(bars).toHaveBeenCalledWith(1001, 41, 'M15', expect.any(Number), expect.any(Number));
    const [card, texts] = render.mock.calls[0];
    expect(card).toMatchObject({
      symbol: 'XAUUSD',
      net: 8.84,
      pips: 119.2,
      lots: 0.01,
      currency: 'USD',
      durationMs: (3 * 60 + 24) * 60_000,
      barLabel: 'M15',
      balance: 1000,
      mode: 'both',
    });
    expect(card.fees).toBeCloseTo(-3.08);
    expect(card.bars).toHaveLength(1);
    // Specs run in UTC.
    expect(texts).toMatchObject({ side: 'Compra', openedTime: '18:16', closedTime: '21:40' });
    expect(texts.date).toMatch(/22.*2026/);
    expect(out).toMatchObject({ url: 'blob:share', name: 'indab-XAUUSD-20261222-2140.png' });
  });

  it('still makes the picture when the bars cannot be read', async () => {
    bars.mockRejectedValue(new Error('TOO_FAST'));
    const { service, render } = setup();
    await service.prepare({
      account: 1001,
      trade: closed,
      symbol: gold,
      lots: 0.01,
      currency: '',
      balance: null,
      mode: 'money',
    });
    expect(render.mock.calls[0][0].bars).toEqual([]);
    expect(render.mock.calls[0][0].fees).toBeNull();
  });

  it('draws the same picture again in another mode without reading the bars', async () => {
    const { service, render } = setup();
    const again = await service.redraw(image(), 'percent');
    expect(bars).not.toHaveBeenCalled();
    expect(render.mock.calls[0][0].mode).toBe('percent');
    expect(again.card.mode).toBe('percent');
    expect(again.name).toBe('indab-XAUUSD-20261222-2140.png');
  });

  it('keeps the last mode picked, amount by default', () => {
    localStorage.removeItem(SHARE_MODE_KEY);
    const { service } = setup();
    expect(service.savedMode()).toBe('money');
    service.saveMode('percent');
    expect(service.savedMode()).toBe('percent');
    localStorage.setItem(SHARE_MODE_KEY, 'nonsense');
    expect(service.savedMode()).toBe('money');
  });

  it("opens the system's share sheet with the picture where there is one", async () => {
    const share = vi.fn(async () => undefined);
    Object.assign(navigator, { share, canShare: () => true });
    const { service } = setup();
    const img = image();
    expect(service.canShare(img)).toBe(true);
    await expect(service.share(img)).resolves.toBe('shared');
    const sent = (share.mock.calls[0] as unknown as [ShareData])[0];
    expect(sent.files?.[0].name).toBe(img.name);
    expect(sent.files?.[0].type).toBe('image/png');
  });

  it('treats a closed share sheet as cancelled, and downloads where sharing fails', async () => {
    const { service } = setup();
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    Object.assign(navigator, {
      share: vi.fn(async () => {
        throw Object.assign(new Error('closed'), { name: 'AbortError' });
      }),
      canShare: () => true,
    });
    await expect(service.share(image())).resolves.toBe('cancelled');
    expect(click).not.toHaveBeenCalled();
    Object.assign(navigator, {
      share: vi.fn(async () => {
        throw Object.assign(new Error('no tap'), { name: 'NotAllowedError' });
      }),
    });
    await expect(service.share(image())).resolves.toBe('downloaded');
    expect(click).toHaveBeenCalledTimes(1);
    click.mockRestore();
  });

  it('downloads the picture where the browser has no share sheet', async () => {
    const { service } = setup();
    const links: HTMLAnchorElement[] = [];
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        links.push(this);
      });
    expect(service.canShare(image())).toBe(false);
    await expect(service.share(image())).resolves.toBe('downloaded');
    expect(links[0].download).toBe('indab-XAUUSD-20261222-2140.png');
    expect(links[0].getAttribute('href')).toBe('blob:share');
    click.mockRestore();
  });

  it('frees the picture once nothing shows it', () => {
    const { service } = setup();
    service.release(image());
    service.release(null);
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
  });
});
