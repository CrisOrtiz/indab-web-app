import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { AuthService } from '../../core/auth/auth.service';
import { DEFAULT_PUSH_SETTINGS, PushSettings, PushState } from '../../core/models/push';
import { PushService } from '../../core/push/push.service';
import { PushSettingsPanel } from './push-settings';

describe('PushSettingsPanel', () => {
  let fixture: ComponentFixture<PushSettingsPanel>;
  let el: HTMLElement;
  const saved = (extra: Partial<PushSettings> = {}): PushSettings => ({
    ...DEFAULT_PUSH_SETTINGS,
    fundingGoals: false,
    note: false,
    ...extra,
  });
  const push = {
    state: vi.fn(async (): Promise<PushState> => 'on'),
    settings: vi.fn(async (): Promise<PushSettings> => saved({ enabled: true })),
    saveSettings: vi.fn(async () => undefined),
    enable: vi.fn(async (): Promise<PushState> => 'on'),
    disable: vi.fn(async () => undefined),
  };

  const render = async (access: { trading?: boolean; funding?: boolean; staff?: boolean }) => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: AuthService,
          useValue: {
            user: signal({ uid: 'ana' }),
            hasTrading: signal(!!access.trading),
            hasFunding: signal(!!access.funding),
            isStaff: signal(!!access.staff),
          },
        },
        { provide: PushService, useValue: push },
      ],
    });
    fixture = TestBed.createComponent(PushSettingsPanel);
    el = fixture.nativeElement;
    await fixture.whenStable();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const box = (topic: string) =>
    el.querySelector<HTMLInputElement>(`[data-testid="push-topic-${topic}"]`);
  const master = () => el.querySelector<HTMLInputElement>('[data-testid="push-enable"]')!;
  const settle = async () => {
    await fixture.whenStable();
    fixture.detectChanges();
  };

  beforeEach(() => vi.clearAllMocks());

  it('shows a checkbox only for what the user gets, with the saved choices', async () => {
    await render({ trading: true });
    expect(master().checked).toBe(true);
    expect(box('trade')?.checked).toBe(true);
    expect(box('note')?.checked).toBe(false);
    expect(box('results')?.checked).toBe(true);
    expect(box('fundingGoals')).toBeNull();
    expect(box('examSubmitted')).toBeNull();
  });

  it("shows mentors and admins their students' activity besides a student's notices", async () => {
    await render({ staff: true });
    expect(box('examSubmitted')).not.toBeNull();
    expect(box('note')).not.toBeNull();
    expect(box('trade')).toBeNull();
  });

  it('shows an admin every kind', async () => {
    await render({ staff: true, trading: true, funding: true });
    expect(el.querySelectorAll('[data-testid^="push-topic-"]').length).toBe(10);
  });

  it('saves a checkbox as soon as it changes', async () => {
    await render({ trading: true, funding: true });
    box('trade')!.click();
    await settle();
    expect(push.saveSettings).toHaveBeenCalledWith('ana', saved({ enabled: true, trade: false }));
  });

  it('turned off, hides the checkboxes and stops push, keeping their marks', async () => {
    await render({ trading: true });
    push.state.mockResolvedValueOnce('off');
    master().click();
    await settle();
    expect(push.saveSettings).toHaveBeenCalledWith('ana', saved({ enabled: false }));
    expect(push.disable).toHaveBeenCalledWith('ana');
    expect(master().checked).toBe(false);
    expect(box('trade')).toBeNull();
  });

  it('turned on again, shows the checkboxes as they were', async () => {
    push.state.mockResolvedValueOnce('off');
    push.settings.mockResolvedValueOnce(saved({ enabled: false }));
    await render({ trading: true });
    expect(box('trade')).toBeNull();
    master().click();
    await settle();
    expect(push.enable).toHaveBeenCalledWith('ana', 'es-419');
    expect(push.saveSettings).toHaveBeenCalledWith('ana', saved({ enabled: true }));
    expect(box('note')?.checked).toBe(false);
    expect(box('trade')?.checked).toBe(true);
  });
});
