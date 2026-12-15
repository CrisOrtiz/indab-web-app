import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SortMove, Sortable } from './sortable';

@Component({
  imports: [Sortable],
  template: `
    <ul appSortable (moved)="move($event)" (dropped)="drops = drops + 1">
      @for (item of items(); track item) {
        <li data-sort-item>
          {{ item }}
          <button type="button" data-sort-handle>grip</button>
        </li>
      }
    </ul>
  `,
})
class Host {
  readonly items = signal(['a', 'b', 'c']);
  drops = 0;

  move({ from, to }: SortMove): void {
    this.items.update((list) => {
      const next = [...list];
      next.splice(to, 0, ...next.splice(from, 1));
      return next;
    });
  }
}

/** Lays the items out in a row, 100 px wide each in their current order, since jsdom has no layout. */
function layOut(el: HTMLElement): void {
  el.querySelectorAll<HTMLElement>('li').forEach((li) => {
    li.getBoundingClientRect = () => {
      const left = [...el.querySelectorAll<HTMLElement>('li')].indexOf(li) * 100;
      return { left, right: left + 100, top: 0, bottom: 100, width: 100, height: 100 } as DOMRect;
    };
  });
}

describe('Sortable', () => {
  const render = () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const text = () => [...el.querySelectorAll('li')].map((li) => li.textContent!.trim()[0]);
    return { fixture, el, text, host: fixture.componentInstance };
  };

  const pointer = (type: string, target: EventTarget, x: number, y = 50) => {
    const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0 });
    target.dispatchEvent(event);
  };

  it('drags an item over another one and reports the drop', async () => {
    const { fixture, el, text, host } = render();
    layOut(el);
    const grip = el.querySelectorAll('button')[0];
    pointer('pointerdown', grip, 50);
    expect(el.querySelector('li')!.classList).toContain('sort-dragging');
    pointer('pointermove', window, 250);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(text()).toEqual(['b', 'c', 'a']);
    pointer('pointerup', window, 250);
    expect(host.drops).toBe(1);
    expect(el.querySelector('.sort-dragging')).toBeNull();
    expect(el.querySelector('ul')!.classList).not.toContain('sort-active');
  });

  it('lands where the pointer stopped after passing several items in one quick move', async () => {
    const { fixture, el, text } = render();
    layOut(el);
    pointer('pointerdown', el.querySelectorAll('button')[0], 50);
    pointer('pointermove', window, 150);
    pointer('pointermove', window, 250);
    for (let i = 0; i < 3; i++) {
      await fixture.whenStable();
      fixture.detectChanges();
    }
    expect(text()).toEqual(['b', 'c', 'a']);
    pointer('pointerup', window, 250);
  });

  it('ignores presses outside a grip', () => {
    const { el, host } = render();
    layOut(el);
    pointer('pointerdown', el.querySelector('li')!, 50);
    pointer('pointerup', window, 50);
    expect(el.querySelector('.sort-dragging')).toBeNull();
    expect(host.drops).toBe(0);
  });

  it('moves an item one place with the arrow keys, not past the ends', async () => {
    const { fixture, el, text, host } = render();
    const press = (i: number, key: string) =>
      el
        .querySelectorAll('button')
        [i].dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    press(0, 'ArrowRight');
    await fixture.whenStable();
    fixture.detectChanges();
    expect(text()).toEqual(['b', 'a', 'c']);
    press(0, 'ArrowUp');
    await fixture.whenStable();
    expect(text()).toEqual(['b', 'a', 'c']);
    expect(host.drops).toBe(1);
  });
});
