import { Component, computed, input } from '@angular/core';

/** A ring that fills toward a goal; the text inside comes from the content. */
@Component({
  selector: 'app-progress-ring',
  template: `
    <svg [attr.viewBox]="'0 0 ' + size() + ' ' + size()" aria-hidden="true">
      <circle class="track" [attr.cx]="c()" [attr.cy]="c()" [attr.r]="r()" />
      <circle
        class="fill"
        [class.done]="ratio() >= 1"
        [attr.cx]="c()"
        [attr.cy]="c()"
        [attr.r]="r()"
        [attr.stroke-dasharray]="length()"
        [attr.stroke-dashoffset]="offset()"
        [attr.transform]="'rotate(-90 ' + c() + ' ' + c() + ')'"
      />
      @if (base() > 0) {
        <circle
          class="base"
          [attr.cx]="c()"
          [attr.cy]="c()"
          [attr.r]="r()"
          [attr.stroke-dasharray]="length()"
          [attr.stroke-dashoffset]="baseOffset()"
          [attr.transform]="'rotate(-90 ' + c() + ' ' + c() + ')'"
        />
      }
    </svg>
    <div class="inside"><ng-content /></div>
  `,
  styles: `
    :host {
      position: relative;
      display: inline-grid;
      place-items: center;
      width: var(--ring-size, 160px);
      aspect-ratio: 1;
    }
    svg {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
    }
    circle {
      fill: none;
      stroke-width: var(--ring-width, 12px);
      stroke-linecap: round;
    }
    .track {
      stroke: var(--ring-track, var(--color-border));
    }
    .fill {
      stroke: var(--ring-color, var(--color-text));
      transition: stroke-dashoffset 0.8s cubic-bezier(0.2, 0.8, 0.2, 1);
    }
    .fill.done {
      stroke: var(--color-up);
    }
    .base {
      stroke: var(--ring-base, var(--color-muted));
      transition: stroke-dashoffset 0.8s cubic-bezier(0.2, 0.8, 0.2, 1);
    }
    .inside {
      position: relative;
      text-align: center;
      line-height: 1.15;
    }
    @media (prefers-reduced-motion: reduce) {
      .fill,
      .base {
        transition: none;
      }
    }
  `,
})
export class ProgressRing {
  /** Progress from 0; anything past 1 shows a full ring. */
  readonly ratio = input(0);
  /** The part of `ratio` drawn first in a muted tone (e.g. a cushion carried in), from 0. */
  readonly base = input(0);
  readonly size = input(160);

  protected readonly c = computed(() => this.size() / 2);
  protected readonly r = computed(() => this.size() / 2 - 10);
  protected readonly length = computed(() => 2 * Math.PI * this.r());
  protected readonly offset = computed(
    () => this.length() * (1 - Math.min(1, Math.max(0, this.ratio()))),
  );
  protected readonly baseOffset = computed(
    () => this.length() * (1 - Math.min(1, Math.max(0, this.base()), Math.max(0, this.ratio()))),
  );
}
