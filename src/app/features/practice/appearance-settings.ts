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
import { returnFocusOnDestroy } from '../../shared/dialog/return-focus';
import {
  APPEARANCE_COLORS,
  APPEARANCE_PRESETS,
  AppearanceColor,
  CROSSHAIR_DEFAULT,
  CROSSHAIR_SNAPS,
  CrosshairSnap,
  AppearanceSwitch,
  ChartAppearance,
  LABEL_DEFAULTS,
  LABEL_MODES,
  LabelMode,
  LabelSetting,
  defaultAlertColor,
  readAppearance,
} from './chart-appearance';

/**
 * The chart's look (Cris, 2026-12-10): ready-made looks, candle, border and wick colours, background,
 * grid, the price alerts' colour (Cris, 2026-12-15), the bar's countdown (Operar), the order's TP
 * and SL bands (Cris, 2026-12-17) and what the labels show of a P/L (Cris, 2026-12-22) and where the crosshair goes (Alejandro, 2026-12-23). Like the indicator settings, nothing changes until "OK"; "Reset" goes back to the theme.
 */
@Component({
  selector: 'app-appearance-settings',
  templateUrl: './appearance-settings.html',
  styleUrls: ['./indicator-settings.scss', './appearance-settings.scss'],
})
export class AppearanceSettings {
  protected readonly i18n = inject(I18n);
  readonly appearance = input<ChartAppearance>({});
  /** The theme's colours, shown for those the user has not picked. */
  readonly defaults = input.required<Record<AppearanceColor, string>>();
  /** Whether the chart shows the forming bar's countdown, so its switch is offered (Operar). */
  readonly countdown = input(false);
  readonly saved = output<ChartAppearance>();
  readonly closed = output<void>();

  protected readonly colors = APPEARANCE_COLORS;
  protected readonly presets = APPEARANCE_PRESETS;
  /** What the SL/TP labels and the entry's label show of a P/L (Cris, 2026-12-22). */
  protected readonly labelSettings = Object.keys(LABEL_DEFAULTS) as LabelSetting[];
  protected readonly labelModes = LABEL_MODES;
  /** Where the crosshair's price line goes (Alejandro, 2026-12-23). */
  protected readonly crosshairSnaps = CROSSHAIR_SNAPS;
  protected readonly draft = signal<ChartAppearance>({});
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  constructor() {
    returnFocusOnDestroy();
    afterNextRender(() => {
      this.draft.set({ ...this.appearance() });
      const dialog = this.dialog().nativeElement;
      if (dialog.showModal) dialog.showModal();
      else dialog.setAttribute('open', '');
    });
  }

  protected colorOf(key: AppearanceColor): string {
    const draft = this.draft();
    const own = draft[key];
    if (own) return own;
    // The alerts follow the background picked here: white, or black on a light one.
    if (key === 'alert') return defaultAlertColor(draft.background ?? this.defaults().background);
    // The borders follow the body picked here until one of their own is picked.
    if (key === 'borderUp' && draft.candleUp) return draft.candleUp;
    if (key === 'borderDown' && draft.candleDown) return draft.candleDown;
    return this.defaults()[key];
  }

  protected setColor(key: AppearanceColor, value: string): void {
    this.draft.update((d) => ({ ...d, [key]: value.toLowerCase() }));
  }

  protected setSwitch(key: AppearanceSwitch, on: boolean): void {
    this.draft.update((d) => ({ ...d, [key]: on }));
  }

  protected labelOf(key: LabelSetting): LabelMode {
    return this.draft()[key] ?? LABEL_DEFAULTS[key];
  }

  protected setLabel(key: LabelSetting, mode: LabelMode): void {
    this.draft.update((d) => ({ ...d, [key]: mode }));
  }

  protected crosshairOf(): CrosshairSnap {
    return this.draft().crosshair ?? CROSSHAIR_DEFAULT;
  }

  protected setCrosshair(snap: CrosshairSnap): void {
    this.draft.update((d) => ({ ...d, crosshair: snap }));
  }

  protected usePreset(look: ChartAppearance): void {
    // A ready-made look changes the colours, not what the labels show or how the crosshair moves.
    this.draft.update((d) => ({
      ...look,
      ...(d.levelLabel && { levelLabel: d.levelLabel }),
      ...(d.entryLabel && { entryLabel: d.entryLabel }),
      ...(d.crosshair && { crosshair: d.crosshair }),
    }));
  }

  /** The colours a preset button shows. */
  protected swatches(look: ChartAppearance): string[] {
    const d = this.defaults();
    return [
      look.background ?? d.background,
      look.candleUp ?? d.candleUp,
      look.candleDown ?? d.candleDown,
    ];
  }

  protected backdropClick(event: MouseEvent): void {
    if (event.target === this.dialog().nativeElement) this.closed.emit();
  }

  protected reset(): void {
    this.draft.set({});
  }

  protected accept(): void {
    this.saved.emit(readAppearance(this.draft()));
  }
}
