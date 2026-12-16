import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  ElementRef,
  TemplateRef,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { I18n } from '../../core/i18n/i18n.service';
import { returnFocusOnDestroy } from '../../shared/dialog/return-focus';
import { matchesQuery } from './chart-windows';
import {
  INDICATOR_CATEGORIES,
  INDICATOR_CATEGORY,
  Indicator,
  IndicatorCategory,
} from './indicators';

/** An indicator as the window lists it: its name, settings and short label as on the chart. */
export interface IndicatorRow {
  indicator: Indicator;
  name: string;
  detail: string | null;
  /** The short label ("BB 20 2"), found by the search too. */
  label: string;
}

/** The section shown: favourites, those on the chart, all, or one category. */
export type IndicatorSection = 'favorites' | 'active' | 'all' | IndicatorCategory;

/**
 * TradingView's "Indicators" window (Cris, 2026-12-11): a search, sections on the left (on a
 * phone, chips on top) and the indicators, each switched on or off by a tap, with a star for
 * favourites and a gear for its settings. Changes apply at once, as in TradingView.
 */
@Component({
  selector: 'app-indicators-window',
  imports: [NgTemplateOutlet],
  templateUrl: './indicators-window.html',
  styleUrl: './chart-window.scss',
})
export class IndicatorsWindow {
  protected readonly i18n = inject(I18n);
  readonly rows = input.required<readonly IndicatorRow[]>();
  readonly active = input.required<ReadonlySet<string>>();
  readonly favorites = input<readonly string[]>([]);
  /** Whether the news switch shows (not in an evaluation that hides them). */
  readonly newsSwitch = input(false);
  readonly newsOn = input(false);
  /** The chart's icons, for the settings gear. */
  readonly icon = input<TemplateRef<unknown> | null>(null);
  readonly toggled = output<string>();
  readonly favoriteToggled = output<string>();
  readonly settings = output<Indicator>();
  readonly newsToggled = output<void>();
  readonly closed = output<void>();

  protected readonly categories = INDICATOR_CATEGORIES;
  protected readonly query = signal('');
  /** Opens on the favourites once there are any, else on all of them. */
  protected readonly section = signal<IndicatorSection | null>(null);
  protected readonly shownSection = computed<IndicatorSection>(
    () => this.section() ?? (this.favorites().length ? 'favorites' : 'all'),
  );
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly search = viewChild.required<ElementRef<HTMLInputElement>>('search');

  /** The rows of the section, or the search's results across all of them. */
  protected readonly shown = computed<readonly IndicatorRow[]>(() => {
    const query = this.query();
    const t = this.i18n.messages().chart.windows;
    if (query.trim()) {
      return this.rows().filter((row) =>
        matchesQuery(
          query,
          row.name,
          row.label,
          row.indicator.kind,
          t.categoryNames[INDICATOR_CATEGORY[row.indicator.kind]],
        ),
      );
    }
    const section = this.shownSection();
    if (section === 'all') return this.rows();
    if (section === 'favorites') {
      const byId = new Map(this.rows().map((row) => [row.indicator.id, row]));
      return this.favorites().flatMap((id) => byId.get(id) ?? []);
    }
    if (section === 'active')
      return this.rows().filter((row) => this.active().has(row.indicator.id));
    return this.rows().filter((row) => INDICATOR_CATEGORY[row.indicator.kind] === section);
  });

  constructor() {
    returnFocusOnDestroy();
    afterNextRender(() => {
      const dialog = this.dialog().nativeElement;
      if (dialog.showModal) dialog.showModal();
      else dialog.setAttribute('open', '');
      // A phone would open its keyboard over the list: only a mouse gets the search focused.
      if (globalThis.matchMedia?.('(hover: hover) and (pointer: fine)').matches) {
        this.search().nativeElement.focus();
      }
    });
  }

  protected pickSection(section: IndicatorSection): void {
    this.section.set(section);
    this.query.set('');
  }

  protected isFavorite(id: string): boolean {
    return this.favorites().includes(id);
  }

  protected backdropClick(event: MouseEvent): void {
    if (event.target === this.dialog().nativeElement) this.closed.emit();
  }
}
