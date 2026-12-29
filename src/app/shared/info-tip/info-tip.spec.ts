import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { InfoTip } from './info-tip';

@Component({
  imports: [InfoTip],
  template: `<span>Drawdown <app-info-tip text="La pérdida total máxima." /></span>
    <button id="away" type="button">Fuera</button>`,
})
class Host {}

@Component({
  imports: [InfoTip],
  template: `<app-info-tip text="Precios al instante." label="Tiempo real"
    ><span class="dot"></span
  ></app-info-tip>`,
})
class DotHost {}

describe('InfoTip', () => {
  it('explains a label, opening on tap and closing outside or with Escape', async () => {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const button = el.querySelector<HTMLButtonElement>('.tip-button')!;
    const tip = el.querySelector('[role="tooltip"]')!;
    expect(button.getAttribute('aria-label')).toBe('Más información');
    expect(button.getAttribute('aria-describedby')).toBe(tip.id);
    expect(tip.textContent?.trim()).toBe('La pérdida total máxima.');

    button.click();
    fixture.detectChanges();
    expect(tip.classList).toContain('open');
    el.querySelector<HTMLButtonElement>('#away')!.click();
    fixture.detectChanges();
    expect(tip.classList).not.toContain('open');

    button.click();
    fixture.detectChanges();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(tip.classList).not.toContain('open');
  });

  it('can show its own content instead of the "i", named by its label', async () => {
    const fixture = TestBed.createComponent(DotHost);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const button = el.querySelector<HTMLButtonElement>('.tip-button')!;
    expect(button.querySelector('.dot')).not.toBeNull();
    expect(button.querySelector('app-icon')).toBeNull();
    expect(button.getAttribute('aria-label')).toBe('Tiempo real');
    button.click();
    fixture.detectChanges();
    expect(el.querySelector('[role="tooltip"]')!.classList).toContain('open');
  });

  it('moves the tip back inside the screen near the right edge', async () => {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const host = el.querySelector<HTMLElement>('app-info-tip')!;
    host.getBoundingClientRect = () =>
      ({ left: 370, width: 22, right: 392, top: 0, bottom: 22, height: 22 }) as DOMRect;
    const width = globalThis.innerWidth;
    Object.defineProperty(globalThis, 'innerWidth', { value: 390, configurable: true });
    el.querySelector<HTMLButtonElement>('.tip-button')!.click();
    fixture.detectChanges();
    Object.defineProperty(globalThis, 'innerWidth', { value: width, configurable: true });
    const tip = el.querySelector<HTMLElement>('[role="tooltip"]')!;
    // Center 381, half width 130: moved 129 px left so it ends 8 px from the edge.
    expect(tip.style.getPropertyValue('--shift')).toBe('-129px');
  });

  it('points at the "i" on the screen, opening below it when there is no room above', async () => {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const host = el.querySelector<HTMLElement>('app-info-tip')!;
    const tip = el.querySelector<HTMLElement>('[role="tooltip"]')!;
    const at = (top: number) =>
      (host.getBoundingClientRect = () =>
        ({ left: 189, width: 22, right: 211, top, bottom: top + 22, height: 22 }) as DOMRect);
    const button = el.querySelector<HTMLButtonElement>('.tip-button')!;

    at(300);
    button.dispatchEvent(new MouseEvent('mouseenter'));
    expect(tip.classList).not.toContain('below');
    expect(tip.style.left).toBe('200px');

    at(10);
    button.dispatchEvent(new MouseEvent('mouseenter'));
    expect(tip.classList).toContain('below');
  });

  it('shows the tip in the top layer, where no panel around it can cut it', async () => {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const tip = el.querySelector<HTMLElement>('[role="tooltip"]')!;
    expect(tip.getAttribute('popover')).toBe('manual');
    // jsdom has no popovers: count the calls instead.
    let open = false;
    const calls = { show: 0, hide: 0 };
    Object.assign(tip, {
      showPopover: () => ((open = true), calls.show++),
      hidePopover: () => ((open = false), calls.hide++),
      matches: (selector: string) => selector === ':popover-open' && open,
    });
    el.querySelector<HTMLButtonElement>('.tip-button')!.dispatchEvent(new MouseEvent('mouseenter'));
    expect(calls.show).toBe(1);
    fixture.destroy();
    expect(calls.hide).toBe(1);
  });

  it('stays in the top layer if the page scrolls as the pointer arrives', async () => {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const tip = el.querySelector<HTMLElement>('[role="tooltip"]')!;
    const calls = { show: 0, hide: 0 };
    let open = false;
    Object.assign(tip, {
      showPopover: () => ((open = true), calls.show++),
      hidePopover: () => ((open = false), calls.hide++),
      matches: (selector: string) => selector === ':popover-open' && open,
    });
    const button = el.querySelector<HTMLButtonElement>('.tip-button')!;
    button.dispatchEvent(new MouseEvent('mouseenter'));
    // Chrome may not show the tip yet (its :hover comes a frame late after a scroll).
    window.dispatchEvent(new Event('scroll'));
    expect(calls.hide).toBe(0);
    button.dispatchEvent(new MouseEvent('mouseleave'));
    window.dispatchEvent(new Event('scroll'));
    expect(calls.hide).toBe(1);
    fixture.destroy();
  });
});
