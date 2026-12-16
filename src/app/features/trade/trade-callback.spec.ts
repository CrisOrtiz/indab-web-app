import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { vi } from 'vitest';
import { AuthService } from '../../core/auth/auth.service';
import { TradeCallback } from './trade-callback';
import { TradeService } from './trade.service';

describe('TradeCallback', () => {
  const complete = vi.fn();

  beforeEach(() => complete.mockReset().mockResolvedValue([]));

  const render = async (query: Record<string, string>) => {
    TestBed.configureTestingModule({
      imports: [TradeCallback],
      providers: [
        provideRouter([]),
        { provide: TradeService, useValue: { complete } },
        { provide: AuthService, useValue: { user: signal({ uid: 'ana' }) } },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParamMap: convertToParamMap(query) } },
        },
      ],
    });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const fixture = TestBed.createComponent(TradeCallback);
    await fixture.whenStable();
    fixture.detectChanges();
    return { el: fixture.nativeElement as HTMLElement, navigate };
  };

  it('hands the code to the server and opens the trading page', async () => {
    const { navigate } = await render({ code: 'c1', state: 's1' });
    expect(complete).toHaveBeenCalledWith('c1', 's1');
    expect(navigate).toHaveBeenCalledWith('/academy/trade', { replaceUrl: true });
  });

  it('says when the user refused or cTrader failed', async () => {
    const refused = await render({ error: 'access_denied' });
    expect(complete).not.toHaveBeenCalled();
    expect(refused.el.textContent).toContain('No se dio permiso');
    TestBed.resetTestingModule();
    complete.mockRejectedValueOnce({
      code: 'functions/failed-precondition',
      details: { code: 'ACCESS_DENIED' },
    });
    const failed = await render({ code: 'c1', state: 's1' });
    expect(failed.el.textContent).toContain('permiso para operar');
  });
});
