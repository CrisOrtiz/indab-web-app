import {
  Component,
  ElementRef,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { TabSlider } from '../../../shared/tab-slider/tab-slider';
import { TradeSymbolItem } from '../../../core/models/broker-trading';
import { I18n } from '../../../core/i18n/i18n.service';
import { SYMBOL_GROUPS, SymbolGroup, searchSymbols, symbolLook } from './symbol-catalog';
import { SymbolIcon } from './symbol-icon';

export type PickerTab = 'favorites' | 'recents' | 'all' | SymbolGroup;

/**
 * The symbol button of "Operar" and its search window, like TradingView's: search box, tabs
 * (favourites, recents, all, then each group the broker has), icons and a star per row.
 */
@Component({
  selector: 'app-symbol-picker',
  imports: [SymbolIcon, TabSlider],
  templateUrl: './symbol-picker.html',
  styleUrl: './symbol-picker.scss',
  host: { '[class.compact]': 'compact()' },
})
export class SymbolPicker {
  protected readonly i18n = inject(I18n);
  readonly symbols = input<readonly TradeSymbolItem[]>([]);
  readonly current = input<TradeSymbolItem | null>(null);
  readonly favorites = input<readonly string[]>([]);
  readonly recents = input<readonly string[]>([]);
  readonly disabled = input(false);
  /** One line, without the description: for a toolbar (Operar's full screen). */
  readonly compact = input(false);
  readonly picked = output<number>();
  readonly favoriteToggled = output<string>();

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly search = viewChild<ElementRef<HTMLInputElement>>('search');
  protected readonly query = signal('');
  protected readonly tab = signal<PickerTab>('all');

  private readonly byName = computed(() => new Map(this.symbols().map((s) => [s.name, s])));
  private readonly groups = computed(
    () => new Map(this.symbols().map((s) => [s.id, symbolLook(s.name).group])),
  );
  /** Tabs with something in them. */
  protected readonly tabs = computed<PickerTab[]>(() => {
    const present = new Set(this.groups().values());
    return [
      ...(this.favoriteItems().length ? (['favorites'] as const) : []),
      ...(this.recentItems().length ? (['recents'] as const) : []),
      'all',
      ...SYMBOL_GROUPS.filter((g) => present.has(g)),
    ];
  });
  protected readonly favoriteItems = computed(() =>
    this.favorites().flatMap((n) => this.byName().get(n) ?? []),
  );
  private readonly recentItems = computed(() =>
    this.recents().flatMap((n) => this.byName().get(n) ?? []),
  );
  protected readonly favoriteSet = computed(() => new Set(this.favorites()));
  protected readonly items = computed(() => {
    const tab = this.tab();
    const base =
      tab === 'favorites'
        ? this.favoriteItems()
        : tab === 'recents'
          ? this.recentItems()
          : tab === 'all'
            ? [...this.symbols()].sort((a, b) => a.name.localeCompare(b.name))
            : this.symbols()
                .filter((s) => this.groups().get(s.id) === tab)
                .sort((a, b) => a.name.localeCompare(b.name));
    return searchSymbols(base, this.query()).slice(0, 200);
  });

  protected groupOf(item: TradeSymbolItem): SymbolGroup {
    return this.groups().get(item.id) ?? 'other';
  }

  open(): void {
    this.query.set('');
    this.tab.set(this.favoriteItems().length ? 'favorites' : 'all');
    this.dialog().nativeElement.showModal();
    setTimeout(() => this.search()?.nativeElement.focus());
  }

  protected close(): void {
    this.dialog().nativeElement.close();
  }

  protected typed(value: string): void {
    this.query.set(value);
    // Searching favourites or recents for something else would find nothing.
    if (value && (this.tab() === 'favorites' || this.tab() === 'recents')) this.tab.set('all');
  }

  protected choose(item: TradeSymbolItem): void {
    this.close();
    if (item.id !== this.current()?.id) this.picked.emit(item.id);
  }

  /** Enter picks the first match. */
  protected enter(): void {
    const first = this.items()[0];
    if (first) this.choose(first);
  }

  /** A click on the backdrop (outside the window's box) closes it. */
  protected backdrop(event: MouseEvent): void {
    if (event.target === this.dialog().nativeElement) this.close();
  }
}
