import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { TabSlider } from './tab-slider';

@Component({
  imports: [TabSlider],
  template: `<section>
    <div class="tabs" appTabSlider tabSliderContent=".panel">
      @for (k of tabs; track k) {
        <button type="button" [class.selected]="tab() === k" (click)="tab.set(k)">{{ k }}</button>
      }
    </div>
    <div class="panel">{{ tab() }}</div>
  </section>`,
})
class Host {
  readonly tabs = ['a', 'b', 'c'];
  readonly tab = signal<string | null>('a');
}

describe('TabSlider', () => {
  const settle = async (fixture: { whenStable(): Promise<unknown> }) => {
    await fixture.whenStable();
    // The row reads the picked tab after Angular's changes, in a MutationObserver callback, and
    // turns its slide on a frame after the first render.
    await new Promise((resolve) => setTimeout(resolve, 40));
  };

  it('puts the marker under the picked tab and slides the content in from its side', async () => {
    const fixture = TestBed.createComponent(Host);
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    const row = el.querySelector<HTMLElement>('.tabs')!;
    const tabs = Array.from(row.querySelectorAll<HTMLElement>('button'));
    tabs.forEach((tab, i) => {
      Object.defineProperty(tab, 'offsetLeft', { value: i * 50 });
      Object.defineProperty(tab, 'offsetWidth', { value: 40 + i });
    });
    const panel = el.querySelector<HTMLElement>('.panel')!;
    const animate = vi.fn();
    panel.animate = animate;

    expect(row.classList).toContain('tab-slider');
    expect(row.classList).toContain('tab-slider-ready');

    tabs[2].click();
    await settle(fixture);
    expect(row.style.getPropertyValue('--tab-x')).toBe('100px');
    expect(row.style.getPropertyValue('--tab-w')).toBe('42px');
    expect(row.parentElement!.style.getPropertyValue('--tab-from')).toBe('20px');
    expect(animate).toHaveBeenCalledTimes(1);
    expect(animate.mock.calls[0][0][0].transform).toBe('translateX(20px)');

    tabs[1].click();
    await settle(fixture);
    expect(row.style.getPropertyValue('--tab-x')).toBe('50px');
    expect(row.parentElement!.style.getPropertyValue('--tab-from')).toBe('-20px');
    expect(animate).toHaveBeenCalledTimes(2);

    // No tab picked: the marker hides.
    fixture.componentInstance.tab.set(null);
    await settle(fixture);
    expect(row.classList).toContain('tab-slider-none');
  });
});
