import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { I18n } from '../../core/i18n/i18n.service';
import { AppInstall, ShareSpot } from '../../core/pwa/app-install.service';
import { InstallHelp } from './install-help';

describe('InstallHelp', () => {
  const helpOpen = signal(true);
  const spot = signal<ShareSpot>('bottom-center');
  const mac = signal(false);
  const install = { helpOpen, spot, mac, closeHelp: () => helpOpen.set(false) };

  const render = async () => {
    TestBed.configureTestingModule({ providers: [{ provide: AppInstall, useValue: install }] });
    const fixture = TestBed.createComponent(InstallHelp);
    await fixture.whenStable();
    return fixture;
  };
  const dialog = (el: HTMLElement) => el.querySelector<HTMLElement>('[role="dialog"]');

  beforeEach(() => {
    helpOpen.set(true);
    spot.set('bottom-center');
    mac.set(false);
  });

  it('explains Share > Add to Home Screen, focused for screen readers', async () => {
    const el = (await render()).nativeElement as HTMLElement;
    expect(dialog(el)?.getAttribute('aria-modal')).toBe('true');
    expect(document.activeElement).toBe(dialog(el));
    const steps = [...el.querySelectorAll('li')].map((li) => li.textContent?.trim());
    expect(steps).toEqual([
      '1Toca el botón Compartir, abajo en el centro.',
      '2Toca «Ver más» o desliza hacia abajo, y elige «Agregar a inicio».',
      '3Deja activo «Abrir como app web», si aparece, y toca «Agregar».',
      '4Abre INDAB desde tu pantalla de inicio y, cuando te lo pida, permite las notificaciones.',
    ]);
    expect(el.querySelector('.pointer')!.className).toContain('bottom-center');
    expect(el.querySelector('.pointer')!.getAttribute('aria-hidden')).toBe('true');
    expect(dialog(el)!.classList).toContain('raised');
  });

  it('points at Safari 26\'s three-line menu, or up at the top-right Share button', async () => {
    spot.set('bottom-left');
    const fixture = await render();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('li')!.textContent).toContain(
      'Toca el ícono de tres rayas a la izquierda de la dirección, abajo',
    );
    expect(el.querySelector('.pointer')!.className).toContain('bottom-left');

    spot.set('top-right');
    await fixture.whenStable();
    expect(el.querySelector('li')!.textContent).toContain('arriba a la derecha');
    expect(el.querySelector('.pointer')!.className).toContain('top-right');
    expect(dialog(el)!.classList).not.toContain('raised');
  });

  it('explains File > Add to Dock in Safari on a Mac, centered and without the arrow', async () => {
    mac.set(true);
    const el = (await render()).nativeElement as HTMLElement;
    expect(dialog(el)!.textContent).toContain('Ábrela desde el Dock, como una app.');
    const steps = [...el.querySelectorAll('li')].map((li) => li.textContent?.trim());
    expect(steps).toEqual([
      '1Haz clic en «Archivo» en la barra de menús, o en el botón Compartir de Safari.',
      '2Elige «Agregar al Dock…».',
      '3Revisa el nombre y haz clic en «Agregar».',
      '4Abre INDAB desde el Dock y, cuando te lo pida, permite las notificaciones.',
    ]);
    expect(el.querySelector('.pointer')).toBeNull();
    expect(dialog(el)!.classList).toContain('desktop');
    expect(dialog(el)!.classList).not.toContain('raised');
  });

  it('closes with the button, the backdrop or Escape', async () => {
    const fixture = await render();
    const el = fixture.nativeElement as HTMLElement;
    el.querySelector<HTMLButtonElement>('.btn')!.click();
    await fixture.whenStable();
    expect(dialog(el)).toBeNull();

    helpOpen.set(true);
    await fixture.whenStable();
    el.querySelector<HTMLElement>('.backdrop')!.click();
    await fixture.whenStable();
    expect(dialog(el)).toBeNull();

    helpOpen.set(true);
    await fixture.whenStable();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await fixture.whenStable();
    expect(dialog(el)).toBeNull();
  });

  it('follows the chosen language', async () => {
    const fixture = await render();
    await TestBed.inject(I18n).use('en-US', false);
    await fixture.whenStable();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('“Add to Home Screen”');
  });
});
