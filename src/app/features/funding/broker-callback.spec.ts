import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { BrokerCallback } from './broker-callback';
import { BROKER_RETURN_KEY, BrokerLinkService } from './broker-link.service';
import { fakeBrokerLinkService } from './testing';

describe('BrokerCallback', () => {
  let links: ReturnType<typeof fakeBrokerLinkService>;

  beforeEach(() => {
    links = fakeBrokerLinkService();
    sessionStorage.clear();
  });

  const render = async (query: Record<string, string>) => {
    TestBed.configureTestingModule({
      imports: [BrokerCallback],
      providers: [
        provideRouter([]),
        { provide: BrokerLinkService, useValue: links },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParamMap: convertToParamMap(query) } },
        },
      ],
    });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const fixture = TestBed.createComponent(BrokerCallback);
    await fixture.whenStable();
    fixture.detectChanges();
    return { el: fixture.nativeElement as HTMLElement, navigate };
  };

  it('hands the code to the server and returns to the account', async () => {
    sessionStorage.setItem(BROKER_RETURN_KEY, '/academy/funding/ana/a1');
    const { navigate } = await render({ code: 'c1', state: 's1' });
    expect(links.complete).toHaveBeenCalledWith('c1', 's1');
    expect(navigate).toHaveBeenCalledWith('/academy/funding/ana/a1#broker', { replaceUrl: true });
    expect(sessionStorage.getItem(BROKER_RETURN_KEY)).toBeNull();
  });

  it('never returns to a path it did not save itself', async () => {
    sessionStorage.setItem(BROKER_RETURN_KEY, 'https://evil.example/x');
    const { navigate } = await render({ code: 'c1', state: 's1' });
    expect(navigate).toHaveBeenCalledWith('/academy/funding#broker', { replaceUrl: true });
  });

  it('says when the user refused or the link expired', async () => {
    const refused = await render({ error: 'access_denied' });
    expect(links.complete).not.toHaveBeenCalled();
    expect(refused.el.textContent).toContain('No diste permiso');
    TestBed.resetTestingModule();
    links.complete.mockRejectedValueOnce({ code: 'functions/failed-precondition' });
    const expired = await render({ code: 'c1', state: 's1' });
    expect(expired.el.textContent).toContain('tardó demasiado');
  });
});
