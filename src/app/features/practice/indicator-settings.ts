import {
  Component,
  ElementRef,
  afterNextRender,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { I18n } from '../../core/i18n/i18n.service';
import { ConfirmDialog } from '../../shared/confirm-dialog/confirm-dialog';
import { returnFocusOnDestroy } from '../../shared/dialog/return-focus';
import { TabSlider } from '../../shared/tab-slider/tab-slider';
import {
  Indicator,
  IndicatorConfig,
  IndicatorInput,
  LINE_STYLES,
  LINE_WIDTHS,
  LineStyle,
  VISIBILITY_TIMEFRAMES,
  clampInput,
  defaultConfig,
  hasScaleValue,
  indicatorLabel,
  readConfig,
} from './indicators';

type Tab = 'inputs' | 'style' | 'visibility';

/**
 * An indicator's settings, as TradingView's dialog: its inputs (lengths, multipliers,
 * switches), the color and width of each of its lines, and the timeframes it shows on. Nothing
 * changes until "OK"; "Reset" puts back how it comes, after a confirmation (Cris, 2026-12-16:
 * against a mis-click). A modal `<dialog>`, so it sits above the
 * chart whatever contains it; a sheet over the whole screen on phones.
 */
@Component({
  selector: 'app-indicator-settings',
  imports: [ConfirmDialog, TabSlider],
  templateUrl: './indicator-settings.html',
  styleUrl: './indicator-settings.scss',
})
export class IndicatorSettings {
  protected readonly i18n = inject(I18n);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  readonly indicator = input.required<Indicator>();
  readonly config = input.required<IndicatorConfig>();
  readonly saved = output<IndicatorConfig>();
  readonly closed = output<void>();

  protected readonly tabs: Tab[] = ['inputs', 'style', 'visibility'];
  protected readonly tab = signal<Tab>('inputs');
  /** The setup being edited; the chart only gets it on "OK". */
  protected readonly draft = signal<IndicatorConfig | null>(null);
  protected readonly widths = LINE_WIDTHS;
  protected readonly styles = LINE_STYLES;
  protected readonly timeframes = VISIBILITY_TIMEFRAMES;
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly confirm = viewChild.required(ConfirmDialog);

  constructor() {
    returnFocusOnDestroy();
    afterNextRender(() => {
      const dialog = this.dialog().nativeElement;
      if (dialog.showModal) {
        dialog.showModal();
      } else {
        // Browsers (and test DOMs) without modal dialogs still show it.
        dialog.setAttribute('open', '');
      }
      this.draft.set(structuredClone(this.config()));
      this.host.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
    });
  }

  /** The setup shown: the draft once made, the given one until then. */
  protected current(): IndicatorConfig {
    return this.draft() ?? this.config();
  }

  protected title(): string {
    const indicator = this.indicator();
    return (
      indicatorLabel(indicator, this.current()) ?? this.i18n.messages().chart.indicatorNames.volume
    );
  }

  private edit(change: (config: IndicatorConfig) => void): void {
    const next = structuredClone(this.current());
    change(next);
    this.draft.set(next);
  }

  protected setNumber(input: IndicatorInput, raw: string): void {
    const value = Number(raw);
    if (raw.trim() !== '' && Number.isFinite(value)) {
      this.edit((c) => (c.inputs[input.key] = clampInput(input, value)));
    }
  }

  /** A time input's minutes as the clock field shows them ("07:30"). */
  protected clockOf(value: number | boolean): string {
    const minutes = Number(value);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
  }

  /** A clock field's "HH:MM" back to minutes of the day. */
  protected setTime(input: IndicatorInput, raw: string): void {
    const match = /^(\d{1,2}):(\d{2})/.exec(raw);
    if (match) {
      const minutes = Number(match[1]) * 60 + Number(match[2]);
      this.edit((c) => (c.inputs[input.key] = clampInput(input, minutes)));
    }
  }

  protected setBool(key: string, value: boolean): void {
    this.edit((c) => (c.inputs[key] = value));
  }

  protected setColor(key: string, value: string): void {
    this.edit((c) => (c.colors[key] = value.toLowerCase()));
  }

  protected setWidth(key: string, value: string): void {
    this.edit((c) => (c.widths[key] = Number(value)));
  }

  protected setStyle(key: string, value: LineStyle): void {
    this.edit((c) => {
      if (c.styles) c.styles[key] = value;
    });
  }

  /** Volume has no name on the chart: its bars say what they are. */
  protected hasLabel(): boolean {
    return this.indicator().kind !== 'volume';
  }

  protected setLabel(shown: boolean): void {
    this.edit((c) => (c.label = shown));
  }

  protected hasValues(): boolean {
    return hasScaleValue(this.indicator());
  }

  protected setValues(shown: boolean): void {
    this.edit((c) => (c.values = shown));
  }

  protected shownOn(seconds: number): boolean {
    return !this.current().hidden.includes(seconds);
  }

  protected setShownOn(seconds: number, shown: boolean): void {
    this.edit((c) => {
      c.hidden = this.timeframes
        .map((t) => t.seconds)
        .filter((s) => (s === seconds ? !shown : c.hidden.includes(s)));
    });
  }

  /** A click on the backdrop (the dialog itself, outside its content) closes it. */
  protected backdropClick(event: MouseEvent): void {
    if (event.target === this.dialog().nativeElement) {
      this.closed.emit();
    }
  }

  /** Puts the defaults back in the draft, once the user confirms (it still needs "OK"). */
  protected async reset(): Promise<void> {
    const t = this.i18n.messages().chart.settings;
    const ok = await this.confirm().ask({
      title: t.resetTitle,
      message: t.resetText(this.title()),
      confirm: t.reset,
      icon: 'restart',
    });
    if (ok) this.draft.set(defaultConfig(this.indicator()));
  }

  protected accept(): void {
    this.saved.emit(readConfig(this.indicator(), this.current()));
  }

  /** Arrow keys move between the tabs, as in a tab list. */
  protected tabKey(event: KeyboardEvent): void {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) {
      return;
    }
    event.preventDefault();
    const i = (this.tabs.indexOf(this.tab()) + step + this.tabs.length) % this.tabs.length;
    this.tab.set(this.tabs[i]);
    this.host.querySelectorAll<HTMLElement>('[role="tab"]')[i]?.focus();
  }
}
