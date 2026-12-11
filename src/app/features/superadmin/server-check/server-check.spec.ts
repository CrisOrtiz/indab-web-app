import { TestBed } from '@angular/core/testing';
import { CLOUD_FUNCTIONS, FunctionsCaller } from '../../../core/firebase/firebase.providers';
import { HealthResult, ServerCheck } from './server-check';

const result: HealthResult = {
  ok: true,
  uid: 'admin',
  appCheck: false,
  region: 'southamerica-west1',
  time: '2026-12-07T12:00:00.000Z',
};

function setup(call: FunctionsCaller['call']) {
  TestBed.configureTestingModule({
    imports: [ServerCheck],
    providers: [{ provide: CLOUD_FUNCTIONS, useValue: { call } }],
  });
  const fixture = TestBed.createComponent(ServerCheck);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const button = () => el.querySelector('button') as HTMLButtonElement;
  return { fixture, el, button };
}

describe('ServerCheck', () => {
  it('calls the server only when asked', async () => {
    const call = vi.fn().mockResolvedValue(result);
    const { fixture, el, button } = setup(call);
    expect(call).not.toHaveBeenCalled();
    expect(button().textContent).toContain('Comprobar servidor');

    button().click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(call).toHaveBeenCalledWith('health');
    expect(el.textContent).toContain('El servidor responde (southamerica-west1).');
    expect(el.textContent).toContain('App Check todavía no verifica');
  });

  it('says when App Check verified the visit', async () => {
    const { fixture, el, button } = setup(vi.fn().mockResolvedValue({ ...result, appCheck: true }));
    button().click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.textContent).toContain('App Check verificó esta visita.');
    expect(el.querySelectorAll('.line.ok')).toHaveLength(2);
  });

  it('shows the error code when the server does not answer', async () => {
    const call = vi.fn().mockRejectedValue({ code: 'functions/not-found' });
    const { fixture, el, button } = setup(call);
    button().click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('.line.error')?.textContent).toContain('functions/not-found');
    expect(button().disabled).toBe(false);
  });
});
