import {
  DestroyRef,
  Directive,
  ElementRef,
  Injector,
  afterNextRender,
  inject,
  output,
} from '@angular/core';

/** One step of a drag: the item at `from` now sits at `to`. */
export interface SortMove {
  from: number;
  to: number;
}

/**
 * Drag and drop to reorder a list (Cris, 2026-12-15): put it on the list and mark each item with
 * `data-sort-item` and its grip with `data-sort-handle` (a button). Dragging a grip, with a mouse
 * or a finger, lifts its item, which follows the pointer while the others slide out of its way;
 * the arrow keys on a focused grip move it one place. Emits each step as `moved` (the page
 * reorders its list) and `dropped` once the item is let go (the page saves the order).
 */
@Directive({
  selector: '[appSortable]',
  host: {
    '(pointerdown)': 'start($event)',
    '(keydown)': 'key($event)',
  },
})
export class Sortable {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  readonly moved = output<SortMove>();
  readonly dropped = output<void>();

  private drag: {
    item: HTMLElement;
    index: number;
    grabX: number;
    grabY: number;
    x: number;
    y: number;
    pending: boolean;
    /** Where every item sits on the page, measured while nothing slides. */
    slots: Map<HTMLElement, Box>;
  } | null = null;

  private readonly onMove = (event: PointerEvent) => this.move(event);
  private readonly onUp = () => this.end();

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stopListening());
  }

  private items(): HTMLElement[] {
    return [...this.host.nativeElement.querySelectorAll<HTMLElement>('[data-sort-item]')];
  }

  protected start(event: PointerEvent): void {
    const handle = (event.target as HTMLElement).closest<HTMLElement>('[data-sort-handle]');
    const item = handle?.closest<HTMLElement>('[data-sort-item]');
    if (!handle || !item || event.button > 0 || this.items().length < 2) return;
    event.preventDefault();
    const rect = item.getBoundingClientRect();
    this.drag = {
      item,
      index: this.items().indexOf(item),
      grabX: event.clientX - rect.left,
      grabY: event.clientY - rect.top,
      x: event.clientX,
      y: event.clientY,
      pending: false,
      slots: this.measure(),
    };
    item.classList.add('sort-dragging');
    this.host.nativeElement.classList.add('sort-active');
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    window.addEventListener('pointercancel', this.onUp);
  }

  private move(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag) return;
    drag.x = event.clientX;
    drag.y = event.clientY;
    this.follow();
    this.hit();
  }

  /**
   * Steps the lifted item onto the one under the pointer. It goes by where the items sit on the
   * page, not where they are drawn mid-slide, so a sliding card can't swap back and forth; and it
   * runs again once a step has rendered, so a pointer that went past several cards while that
   * step was pending still lands where it stopped.
   */
  private hit(): void {
    const drag = this.drag;
    if (!drag || drag.pending) return;
    const x = drag.x + scrollX;
    const y = drag.y + scrollY;
    const target = this.items().findIndex((other) => {
      const r = drag.slots.get(other);
      return (
        other !== drag.item && !!r && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom
      );
    });
    if (target >= 0) this.step(drag.index, target);
  }

  /** Each item's layout box in page coordinates, without the slide or drag transforms. */
  private measure(): Map<HTMLElement, Box> {
    return new Map(
      this.items().map((el) => {
        // A slide still running would skew the box; the next slide starts from where it is drawn.
        el.getAnimations?.().forEach((a) => a.finish());
        const r = el.getBoundingClientRect();
        const [tx, ty] = el === this.drag?.item ? offsetOf(el) : [0, 0];
        const left = r.left - tx + scrollX;
        const top = r.top - ty + scrollY;
        return [el, { left, top, right: left + r.width, bottom: top + r.height }];
      }),
    );
  }

  /** Keeps the lifted item under the pointer, wherever its slot is now. */
  private follow(): void {
    const drag = this.drag;
    if (!drag) return;
    const { item } = drag;
    const shown = item.getBoundingClientRect();
    const [tx, ty] = offsetOf(item);
    const left = shown.left - tx;
    const top = shown.top - ty;
    item.style.transform = `translate(${drag.x - drag.grabX - left}px, ${drag.y - drag.grabY - top}px)`;
  }

  /** Moves an item and slides the others from where they were to their new places. */
  private step(from: number, to: number, refocus?: HTMLElement): void {
    const before = new Map(this.items().map((el) => [el, el.getBoundingClientRect()]));
    if (this.drag) this.drag.pending = true;
    this.moved.emit({ from, to });
    afterNextRender(
      () => {
        const slots = this.measure();
        for (const [el, was] of before) {
          if (el === this.drag?.item) continue;
          const now = el.getBoundingClientRect();
          const dx = was.left - now.left;
          const dy = was.top - now.top;
          if ((dx || dy) && typeof el.animate === 'function' && !reducedMotion()) {
            el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], {
              duration: 180,
              easing: 'ease-out',
            });
          }
        }
        if (this.drag) {
          this.drag.index = this.items().indexOf(this.drag.item);
          this.drag.slots = slots;
          this.drag.pending = false;
          this.follow();
          this.hit();
        }
        refocus?.focus();
      },
      { injector: this.injector },
    );
  }

  private end(): void {
    const drag = this.drag;
    if (!drag) return;
    this.stopListening();
    this.drag = null;
    drag.item.classList.remove('sort-dragging');
    drag.item.style.transform = '';
    this.host.nativeElement.classList.remove('sort-active');
    this.dropped.emit();
  }

  protected key(event: KeyboardEvent): void {
    const handle = (event.target as HTMLElement).closest<HTMLElement>('[data-sort-handle]');
    const item = handle?.closest<HTMLElement>('[data-sort-item]');
    if (!handle || !item || this.drag) return;
    const items = this.items();
    const from = items.indexOf(item);
    const delta = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[event.key];
    if (!delta) return;
    event.preventDefault();
    const to = from + delta;
    if (to < 0 || to >= items.length) return;
    this.step(from, to, handle);
    this.dropped.emit();
  }

  private stopListening(): void {
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    window.removeEventListener('pointercancel', this.onUp);
  }
}

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The translate an element's inline transform holds, in pixels. */
function offsetOf(el: HTMLElement): [number, number] {
  const match = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(el.style.transform);
  return match ? [Number(match[1]), Number(match[2])] : [0, 0];
}

function reducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}
