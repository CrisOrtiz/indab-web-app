import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { AuthService } from '../../core/auth/auth.service';
import { DEFAULT_PUSH_SETTINGS, PushSettings, PushState } from '../../core/models/push';
import { PushService } from '../../core/push/push.service';
import { PUSH_PROMPT_KEY, PushPrompt } from './push-prompt';

describe('PushPrompt', () => {
  let fixture: ComponentFixture<PushPrompt>;
  let el: HTMLElement;
  const push = {
    state: vi.fn(async (): Promise<PushState> => 'off'),
    savedSettings: vi.fn(async (): Promise<PushSettings | null> => null),
    saveSettings: vi.fn(async () => undefined),
    enable: vi.fn(async (): Promise<PushState> => 'on'),
  };

  const render = async (area: 'trade' | 'funding', access = true) => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: AuthService,
          useValue: {
            user: signal({ uid: 'ana' }),
            hasTrading: signal(access),
            hasFunding: signal(access),
          },
        },
        { provide: PushService, useValue: push },
      ],
    });
    fixture = TestBed.createComponent(PushPrompt);
    fixture.componentRef.setInput('area', area);
    el = fixture.nativeElement;
    await settle();
  };
  const settle = async () => {
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const prompt = () => el.querySelector('[data-testid="push-prompt"]');

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.removeItem(PUSH_PROMPT_KEY);
  });

  it('asks someone with access who never chose', async () => {
    await render('trade');
    expect(prompt()).not.toBeNull();
  });

  it('asks nobody without access to the page', async () => {
    await render('funding', false);
    expect(prompt()).toBeNull();
    expect(push.state).not.toHaveBeenCalled();
  });

  it('does not ask someone who turned push off, or whose device already has it', async () => {
    push.savedSettings.mockResolvedValueOnce({ ...DEFAULT_PUSH_SETTINGS, enabled: false });
    await render('trade');
    expect(prompt()).toBeNull();
    TestBed.resetTestingModule();
    push.state.mockResolvedValueOnce('on');
    await render('trade');
    expect(prompt()).toBeNull();
  });

  it('turns push on with every kind checked', async () => {
    await render('funding');
    el.querySelector<HTMLButtonElement>('[data-testid="push-prompt-enable"]')!.click();
    await settle();
    expect(push.enable).toHaveBeenCalledWith('ana', expect.any(String));
    expect(push.saveSettings).toHaveBeenCalledWith('ana', {
      ...DEFAULT_PUSH_SETTINGS,
      enabled: true,
    });
    expect(prompt()).toBeNull();
  });

  it('stays quiet on this device after "not now"', async () => {
    await render('trade');
    el.querySelector<HTMLButtonElement>('[data-testid="push-prompt-later"]')!.click();
    await settle();
    expect(prompt()).toBeNull();
    TestBed.resetTestingModule();
    await render('trade');
    expect(prompt()).toBeNull();
  });
});
