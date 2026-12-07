import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { InfoTip } from './info-tip';

@Component({
  imports: [InfoTip],
  template: `<span>Drawdown <app-info-tip text="La pérdida total máxima." /></span>
    <button id="away" type="button">Fuera</button>`,
})
class Host {}

describe('InfoTip', () => {
  it('explains a label, opening on tap and closing outside or with Escape', async () => {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const button = el.querySelector<HTMLButtonElement>('.tip-button')!;
    const tip = el.querySelector('[role="tooltip"]')!;
    expect(button.getAttribute('aria-label')).toBe('Más información');
    expect(button.getAttribute('aria-describedby')).toBe(tip.id);
    expect(tip.textContent).toBe('La pérdida total máxima.');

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
});
