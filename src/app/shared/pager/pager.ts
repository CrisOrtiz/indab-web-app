import { Component, WritableSignal, computed, inject, input, output, signal } from '@angular/core';
import { I18n } from '../../core/i18n/i18n.service';

/**
 * Previous / next buttons and the page number under a long list. `page` is zero-based; `pages`
 * (total) is known for lists in memory and unknown for cursor-paged Firestore queries, which
 * only know whether another page follows (`hasNext`).
 */
@Component({
  selector: 'app-pager',
  template: `
    @let t = i18n.messages().lists;
    @if (shown()) {
      <nav class="pager" [attr.aria-label]="t.pagination">
        <button
          type="button"
          class="btn btn-outline small"
          [disabled]="page() === 0 || busy()"
          (click)="previous.emit()"
        >
          {{ t.previous }}
        </button>
        <span aria-live="polite">
          {{ pages() === null ? t.page(page() + 1) : t.pageOf(page() + 1, pages()!) }}
        </span>
        <button
          type="button"
          class="btn btn-outline small"
          [disabled]="!hasNext() || busy()"
          (click)="next.emit()"
        >
          {{ t.next }}
        </button>
        @if (sizes().length) {
          <label class="size">
            {{ t.perPage }}
            <select
              data-testid="pager-size"
              [value]="size()"
              [disabled]="busy()"
              (change)="sizeChange.emit(+$any($event.target).value)"
            >
              @for (s of sizes(); track s) {
                <option [value]="s" [selected]="s === size()">{{ s }}</option>
              }
            </select>
          </label>
        }
      </nav>
    }
  `,
  styles: `
    .pager {
      display: flex;
      align-items: center;
      justify-content: center;
      flex-wrap: wrap;
      gap: 12px;
      margin: 16px 0;
      font-variant-numeric: tabular-nums;
    }

    .btn.small {
      padding: 4px 12px;
    }

    .size {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 0.875rem;
      color: var(--color-muted);
    }

    .size select {
      padding: 4px 8px;
      border: 1px solid var(--color-border);
      border-radius: var(--radius);
      background: var(--color-bg);
      color: var(--color-text);
      font: inherit;
    }
  `,
})
export class Pager {
  protected readonly i18n = inject(I18n);

  readonly page = input.required<number>();
  readonly hasNext = input.required<boolean>();
  readonly pages = input<number | null>(null);
  /** Disables the buttons while a page loads. */
  readonly busy = input(false);

  /** Page sizes to pick from (none: no picker). */
  readonly sizes = input<readonly number[]>([]);
  readonly size = input(0);

  readonly previous = output<void>();
  readonly next = output<void>();
  readonly sizeChange = output<number>();

  /**
   * Shown when there is more than one page, or when a bigger size than the smallest was picked
   * (so the list can be made shorter again).
   */
  protected readonly shown = computed(
    () =>
      this.page() > 0 ||
      this.hasNext() ||
      (this.sizes().length > 0 && this.size() > Math.min(...this.sizes())),
  );
}

/** The page sizes lists offer (Cris, 2026-12-12). */
export const PAGE_SIZES: readonly number[] = [10, 20, 50, 100];

/**
 * A page size kept in this browser under `key`, so a list opens with the size last picked.
 * Falls back to `fallback` when nothing (or something not in `allowed`) is stored.
 */
export function storedPageSize(
  key: string,
  fallback: number,
  allowed: readonly number[] = PAGE_SIZES,
): WritableSignal<number> {
  let start = fallback;
  try {
    const saved = Number(globalThis.localStorage?.getItem(key));
    if (allowed.includes(saved)) start = saved;
  } catch {
    // No storage (private mode, server): the fallback.
  }
  const size = signal(start);
  const set = size.set.bind(size);
  size.set = (value: number) => {
    set(value);
    try {
      globalThis.localStorage?.setItem(key, String(value));
    } catch {
      // Not kept; the size still applies now.
    }
  };
  return size;
}
