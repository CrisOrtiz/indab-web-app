import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SheetDrag } from './sheet-drag';

@Component({
  imports: [SheetDrag],
  template: `<aside class="ticket">
    <button type="button" class="bar" appSheetDrag (dismissed)="closed.set(closed() + 1)"></button>
  </aside>`,
})
class Host {
  readonly closed = signal(0);
}

describe('SheetDrag', () => {
  const pointer = (el: Element, type: string, clientY: number) =>
    el.dispatchEvent(new MouseEvent(type, { clientY, bubbles: true }));

  it('closes the sheet on a tap or a long drag down, and springs back after a short one', async () => {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const bar = el.querySelector('.bar')!;
    const sheet = el.querySelector<HTMLElement>('.ticket')!;

    pointer(bar, 'pointerdown', 100);
    pointer(bar, 'pointermove', 130);
    expect(sheet.style.transform).toBe('translateY(30px)');
    pointer(bar, 'pointerup', 130);
    expect(sheet.style.transform).toBe('');
    expect(fixture.componentInstance.closed()).toBe(0);

    pointer(bar, 'pointerdown', 100);
    pointer(bar, 'pointermove', 200);
    pointer(bar, 'pointerup', 200);
    expect(fixture.componentInstance.closed()).toBe(1);

    pointer(bar, 'pointerdown', 100);
    pointer(bar, 'pointerup', 101);
    expect(fixture.componentInstance.closed()).toBe(2);
  });
});
