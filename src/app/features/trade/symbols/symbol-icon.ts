import { Component, computed, input } from '@angular/core';
import { symbolLook } from './symbol-catalog';

/** A symbol's icon: one image, or two overlapped for a pair (base over quote), like TradingView. */
@Component({
  selector: 'app-symbol-icon',
  template: `
    @for (src of look().icons; track $index) {
      <img [src]="src" alt="" loading="lazy" decoding="async" />
    }
  `,
  styles: `
    :host {
      position: relative;
      display: inline-block;
      flex: none;
      width: var(--size, 28px);
      height: var(--size, 28px);
    }

    img {
      position: absolute;
      top: 0;
      left: 0;
      width: 100%;
      height: 100%;
      border-radius: 50%;
      object-fit: cover;
      box-shadow: 0 0 0 1.5px var(--color-bg);
    }

    :host(.pair) img:first-child {
      width: 70%;
      height: 70%;
      z-index: 1;
    }

    :host(.pair) img:last-child {
      top: 30%;
      left: 30%;
      width: 70%;
      height: 70%;
    }
  `,
  host: { '[class.pair]': 'look().icons.length > 1', 'aria-hidden': 'true' },
})
export class SymbolIcon {
  readonly name = input.required<string>();
  protected readonly look = computed(() => symbolLook(this.name()));
}
