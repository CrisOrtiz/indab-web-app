import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { AuthService } from '../../core/auth/auth.service';
import { FIRESTORE } from '../../core/firebase/firebase.providers';
import { ChartSettingsService } from './chart-settings.service';

vi.mock('firebase/firestore', () => ({
  doc: vi.fn((_db, ...path: string[]) => ({ path: path.join('/') })),
  getDoc: vi.fn(),
  setDoc: vi.fn(async () => undefined),
  serverTimestamp: vi.fn(() => 'NOW'),
}));

import { getDoc, setDoc } from 'firebase/firestore';

describe('ChartSettingsService', () => {
  const user = signal<{ uid: string } | null>({ uid: 'ana' });
  let service: ChartSettingsService;
  const saved = (data: unknown) =>
    vi.mocked(getDoc).mockResolvedValue({ data: () => data } as never);

  beforeEach(() => {
    vi.clearAllMocks();
    user.set({ uid: 'ana' });
    TestBed.configureTestingModule({
      providers: [
        { provide: FIRESTORE, useValue: {} },
        { provide: AuthService, useValue: { user } },
      ],
    });
    service = TestBed.inject(ChartSettingsService);
  });

  it("loads the user's indicators once per user", async () => {
    saved({ indicators: ['ema100', 'ema200'] });
    await service.load();
    expect(getDoc).toHaveBeenCalledWith({ path: 'users/ana/settings/chart' });
    expect(service.indicators()).toEqual(['ema100', 'ema200']);

    await service.load();
    expect(getDoc).toHaveBeenCalledTimes(1);

    // Another user starts from the defaults until theirs load.
    saved(undefined);
    user.set({ uid: 'bob' });
    await service.load();
    expect(getDoc).toHaveBeenCalledTimes(2);
    expect(service.indicators()).toBeNull();
  });

  it('keeps the defaults when nothing valid was saved or the read fails', async () => {
    saved({ indicators: ['ichimoku'] });
    await service.load();
    expect(service.indicators()).toBeNull();

    user.set({ uid: 'bob' });
    vi.mocked(getDoc).mockRejectedValue(new Error('offline'));
    await service.load();
    expect(service.indicators()).toBeNull();
  });

  it('saves the indicators picked, and shows them even if the write fails', async () => {
    await service.saveIndicators(['ema200', 'rsi14']);
    expect(setDoc).toHaveBeenCalledWith(
      { path: 'users/ana/settings/chart' },
      {
        indicators: ['ema200', 'rsi14'],
        news: true,
        configs: {},
        appearance: {},
        chartType: 'candles',
        favoriteIndicators: [],
        favoriteTools: [],
        paneSizes: {},
        drawingStyles: {},
        drawingTemplates: {},
        updatedAt: 'NOW',
      },
    );
    expect(service.indicators()).toEqual(['ema200', 'rsi14']);

    vi.mocked(setDoc).mockRejectedValueOnce(new Error('offline'));
    await service.saveIndicators([]);
    expect(service.indicators()).toEqual([]);
  });

  it('keeps whether the chart shows the news, on by default', async () => {
    saved({ indicators: ['rsi14'] });
    await service.load();
    expect(service.news()).toBe(true);

    user.set({ uid: 'bob' });
    saved({ indicators: ['rsi14'], news: false });
    await service.load();
    expect(service.news()).toBe(false);

    await service.saveNews(true);
    expect(setDoc).toHaveBeenLastCalledWith(
      { path: 'users/bob/settings/chart' },
      {
        indicators: ['rsi14'],
        news: true,
        configs: {},
        appearance: {},
        chartType: 'candles',
        favoriteIndicators: [],
        favoriteTools: [],
        paneSizes: {},
        drawingStyles: {},
        drawingTemplates: {},
        updatedAt: 'NOW',
      },
    );
    expect(service.news()).toBe(true);
  });

  it('saves the default indicators with the news switch when none were picked', async () => {
    await service.saveNews(false);
    expect(setDoc).toHaveBeenCalledWith(
      { path: 'users/ana/settings/chart' },
      {
        indicators: ['rsi14'],
        news: false,
        configs: {},
        appearance: {},
        chartType: 'candles',
        favoriteIndicators: [],
        favoriteTools: [],
        paneSizes: {},
        drawingStyles: {},
        drawingTemplates: {},
        updatedAt: 'NOW',
      },
    );
  });

  it('loads how the user set up indicators, made safe, and dropping unknown ones', async () => {
    saved({
      indicators: ['bollinger'],
      configs: {
        bollinger: { inputs: { length: 30, mult: 99 }, colors: { basis: '#ABCDEF' }, hidden: [60] },
        ichimoku: { inputs: {} },
      },
    });
    await service.load();
    expect(service.configs()).toEqual({
      bollinger: {
        // The multiplier is kept within its bounds; what is missing comes as default.
        inputs: { length: 30, mult: 20 },
        colors: { basis: '#abcdef', upper: '#2962ff', lower: '#2962ff' },
        widths: { basis: 1, upper: 1, lower: 1 },
        hidden: [60],
        label: true,
        values: false,
      },
    });
  });

  it('loads and keeps the chart look, dropping bad colours', async () => {
    saved({
      indicators: ['rsi14'],
      appearance: { candleUp: '#FFFFFF', candleDown: 'red', grid: false },
    });
    await service.load();
    expect(service.appearance()).toEqual({ candleUp: '#ffffff', grid: false });
    await service.saveAppearance({ background: '#000000' });
    expect(setDoc).toHaveBeenLastCalledWith(
      { path: 'users/ana/settings/chart' },
      {
        indicators: ['rsi14'],
        news: true,
        configs: {},
        appearance: { background: '#000000' },
        chartType: 'candles',
        favoriteIndicators: [],
        favoriteTools: [],
        paneSizes: {},
        drawingStyles: {},
        drawingTemplates: {},
        updatedAt: 'NOW',
      },
    );
  });

  it('saves setups with the indicators on, the defaults until the user picks any', async () => {
    const config = {
      inputs: { length: 50 },
      colors: { ema: '#ff9800' },
      widths: { ema: 3 },
      hidden: [],
      label: true,
      values: false,
    };
    await service.saveConfigs({ ema100: config });
    expect(setDoc).toHaveBeenLastCalledWith(
      { path: 'users/ana/settings/chart' },
      {
        indicators: ['rsi14'],
        news: true,
        configs: { ema100: config },
        appearance: {},
        chartType: 'candles',
        favoriteIndicators: [],
        favoriteTools: [],
        paneSizes: {},
        drawingStyles: {},
        drawingTemplates: {},
        updatedAt: 'NOW',
      },
    );
    expect(service.configs()).toEqual({ ema100: config });

    // Switching indicators keeps the setups.
    await service.saveIndicators(['ema100']);
    expect(setDoc).toHaveBeenLastCalledWith(
      { path: 'users/ana/settings/chart' },
      {
        indicators: ['ema100'],
        news: true,
        configs: { ema100: config },
        appearance: {},
        chartType: 'candles',
        favoriteIndicators: [],
        favoriteTools: [],
        paneSizes: {},
        drawingStyles: {},
        drawingTemplates: {},
        updatedAt: 'NOW',
      },
    );
  });

  it("loads and keeps Operar's chart type, candles for anything unknown", async () => {
    saved({ indicators: ['rsi14'], chartType: 'heikin' });
    await service.load();
    expect(service.chartType()).toBe('heikin');

    user.set({ uid: 'bob' });
    saved({ indicators: ['rsi14'], chartType: 'renko' });
    await service.load();
    expect(service.chartType()).toBe('candles');

    await service.saveChartType('area');
    expect(service.chartType()).toBe('area');
    expect(setDoc).toHaveBeenLastCalledWith(
      { path: 'users/bob/settings/chart' },
      expect.objectContaining({ chartType: 'area' }),
    );
  });

  it('loads and keeps starred indicators and drawing tools, dropping unknown ones', async () => {
    saved({
      indicators: ['rsi14'],
      favoriteIndicators: ['macd', 'ichimoku', 'macd', 'ema100'],
      favoriteTools: ['fib', 'ai', 'gannfan', 7],
    });
    await service.load();
    expect(service.favoriteIndicators()).toEqual(['macd', 'ema100']);
    expect(service.favoriteTools()).toEqual(['fib', 'gannfan']);

    await service.saveFavoriteTools(['fib', 'gannfan', 'xabcd']);
    expect(setDoc).toHaveBeenLastCalledWith(
      { path: 'users/ana/settings/chart' },
      expect.objectContaining({
        indicators: ['rsi14'],
        favoriteIndicators: ['macd', 'ema100'],
        favoriteTools: ['fib', 'gannfan', 'xabcd'],
      }),
    );
    await service.saveFavoriteIndicators(['vwap']);
    expect(setDoc).toHaveBeenLastCalledWith(
      { path: 'users/ana/settings/chart' },
      expect.objectContaining({ favoriteIndicators: ['vwap'] }),
    );

    // Another user starts with none.
    saved(undefined);
    user.set({ uid: 'bob' });
    await service.load();
    expect(service.favoriteIndicators()).toEqual([]);
    expect(service.favoriteTools()).toEqual([]);
  });

  it('keeps how the user left each kind of drawing, dropping bad or unknown ones', async () => {
    saved({
      indicators: ['rsi14'],
      drawingStyles: {
        fib: { color: '#F23645', valuesSide: 'right', locked: true },
        level: { width: 3 },
        ai: { color: '#000000' },
        rect: 'red',
      },
    });
    await service.load();
    expect(service.drawingStyles()).toEqual({
      fib: { color: '#f23645', valuesSide: 'right' },
      level: { width: 3 },
    });
    await service.saveDrawingStyles({ fib: { color: '#089981' }, nope: { width: 2 } });
    expect(service.drawingStyles()).toEqual({ fib: { color: '#089981' } });
    expect(setDoc).toHaveBeenLastCalledWith(
      { path: 'users/ana/settings/chart' },
      expect.objectContaining({ drawingStyles: { fib: { color: '#089981' } } }),
    );
  });

  it("keeps the user's drawing templates, dropping bad or unknown ones", async () => {
    saved({
      indicators: ['rsi14'],
      drawingTemplates: {
        fib: [
          { id: 'a', name: '  Rojo  ', look: { color: '#F23645', locked: true }, isDefault: true },
          { id: 'b', name: '', look: {} },
          { id: 'a', name: 'Repetida', look: {} },
          { id: 'c', name: 'Otra', look: { color: '#089981' }, isDefault: true },
        ],
        ai: [{ id: 'd', name: 'IA', look: {} }],
        rect: 'red',
      },
    });
    await service.load();
    expect(service.drawingTemplates()).toEqual({
      fib: [
        { id: 'a', name: 'Rojo', look: { color: '#f23645' }, isDefault: true },
        { id: 'c', name: 'Otra', look: { color: '#089981' } },
      ],
    });
    const next = { trend: [{ id: 'e', name: 'Gruesa', look: { width: 4 } }], nope: [] };
    await service.saveDrawingTemplates(next);
    expect(service.drawingTemplates()).toEqual({ trend: next.trend });
    expect(setDoc).toHaveBeenLastCalledWith(
      { path: 'users/ana/settings/chart' },
      expect.objectContaining({ drawingTemplates: { trend: next.trend } }),
    );
  });

  it('keeps how tall the user left the indicator panes, known indicators only', async () => {
    saved({ indicators: ['rsi14'], paneSizes: { rsi14: 0.3, gone: 0.2, macd: 5 } });
    await service.load();
    expect(service.paneSizes()).toEqual({ rsi14: 0.3 });
    await service.savePaneSizes({ rsi14: 0.25 });
    expect(setDoc).toHaveBeenLastCalledWith(
      { path: 'users/ana/settings/chart' },
      expect.objectContaining({ indicators: ['rsi14'], paneSizes: { rsi14: 0.25 } }),
    );
  });
});
