import { TestBed } from '@angular/core/testing';
import { ConfirmDialog } from './confirm-dialog';

describe('ConfirmDialog', () => {
  const render = async () => {
    const fixture = TestBed.createComponent(ConfirmDialog);
    await fixture.whenStable();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  };
  const click = (el: HTMLElement, text: string) =>
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!.click();

  it('answers true when the user goes ahead', async () => {
    const { fixture, el } = await render();
    const answer = fixture.componentInstance.ask({
      title: '¿Borrar?',
      message: 'No se puede deshacer.',
      confirm: 'Borrar',
      tone: 'danger',
    });
    fixture.detectChanges();
    expect(el.querySelector('dialog')!.hasAttribute('open')).toBe(true);
    expect(el.textContent).toContain('No se puede deshacer.');
    expect(el.querySelector('.danger-solid')?.textContent?.trim()).toBe('Borrar');
    click(el, 'Borrar');
    await expect(answer).resolves.toBe(true);
    expect(el.querySelector('dialog')!.hasAttribute('open')).toBe(false);
  });

  it('answers false on cancel, with the shared label', async () => {
    const { fixture, el } = await render();
    const answer = fixture.componentInstance.ask({ title: 'T', message: 'M', confirm: 'OK' });
    fixture.detectChanges();
    expect(el.querySelector('.danger-solid')).toBeNull();
    click(el, 'Cancelar');
    await expect(answer).resolves.toBe(false);
  });

  it('answers false when another question replaces it', async () => {
    const { fixture } = await render();
    const first = fixture.componentInstance.ask({ title: 'A', message: 'A', confirm: 'A' });
    void fixture.componentInstance.ask({ title: 'B', message: 'B', confirm: 'B' });
    await expect(first).resolves.toBe(false);
  });
});
