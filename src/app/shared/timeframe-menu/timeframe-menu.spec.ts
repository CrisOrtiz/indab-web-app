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
  readonly options = [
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
