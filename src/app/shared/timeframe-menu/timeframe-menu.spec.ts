import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TimeframeMenu } from './timeframe-menu';

@Component({
  imports: [TimeframeMenu],
  template: `<app-timeframe-menu
      label="Temporalidad"
      [options]="options"
      [value]="value()"
      (picked)="value.set($event)"
    />
    <button id="away" type="button">Fuera</button>`,
})
class Host {
  options: { value: string; label: string; group?: string }[] = [
    { value: 'M1', label: '1m' },
    { value: 'M15', label: '15m' },
    { value: 'H1', label: '1h' },
  ];
  readonly value = signal('M15');
}

describe('TimeframeMenu', () => {
  it('shows the timeframe on one button and picks another from its menu', async () => {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const trigger = el.querySelector<HTMLButtonElement>('.tf-trigger')!;
    expect(trigger.textContent).toContain('15m');
    expect(trigger.getAttribute('aria-label')).toBe('Temporalidad: 15m');
    expect(el.querySelector('[role="menu"]')).toBeNull();

    trigger.click();
    fixture.detectChanges();
    const items = [...el.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')];
    expect(items.map((b) => b.textContent!.trim())).toEqual(['1m', '15m', '1h']);
    expect(items[1].getAttribute('aria-checked')).toBe('true');
    items[2].click();
    await fixture.whenStable();
    expect(fixture.componentInstance.value()).toBe('H1');
    expect(el.querySelector('[role="menu"]')).toBeNull();
    expect(trigger.textContent).toContain('1h');
  });

  it('groups many timeframes under headings and moves with the arrow keys', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.options = [
      { value: 'M1', label: '1m', group: 'Minutos' },
      { value: 'M2', label: '2m', group: 'Minutos' },
      { value: 'M15', label: '15m', group: 'Minutos' },
      { value: 'H1', label: '1h', group: 'Horas' },
      { value: 'H12', label: '12h', group: 'Horas' },
      { value: 'D1', label: '1D', group: 'Días' },
    ];
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    el.querySelector<HTMLButtonElement>('.tf-trigger')!.click();
    fixture.detectChanges();
    const groups = [...el.querySelectorAll('[role="group"]')];
    expect(groups.map((g) => g.getAttribute('aria-label'))).toEqual(['Minutos', 'Horas', 'Días']);
    expect(groups[1].textContent).toContain('12h');
    await new Promise((done) => setTimeout(done));
    const items = [...el.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')];
    // The picked one takes the focus; the arrows go on from it.
    expect(document.activeElement).toBe(items[2]);
    const menu = el.querySelector('[role="menu"]')!;
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(document.activeElement).toBe(items[3]);
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    expect(document.activeElement).toBe(items[5]);
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    expect(document.activeElement).toBe(items[1]);
  });

  it('closes on a tap elsewhere or Escape', async () => {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const trigger = el.querySelector<HTMLButtonElement>('.tf-trigger')!;
    trigger.click();
    fixture.detectChanges();
    el.querySelector('#away')!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    fixture.detectChanges();
    expect(el.querySelector('[role="menu"]')).toBeNull();
    trigger.click();
    fixture.detectChanges();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(el.querySelector('[role="menu"]')).toBeNull();
  });
});
