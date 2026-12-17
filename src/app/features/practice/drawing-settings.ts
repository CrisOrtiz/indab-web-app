import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { I18n } from '../../core/i18n/i18n.service';
import { ConfirmDialog } from '../../shared/confirm-dialog/confirm-dialog';
import { Icon } from '../../shared/icon/icon';
import { TabSlider } from '../../shared/tab-slider/tab-slider';
import {
  DRAWING_LABEL_MAX,
  DRAWING_WIDTHS,
  DrawingLevel,
  LABEL_SIDES,
  LAYER_MOVES,
  LINE_DASHES,
  LayerMove,
  MAX_FILL,
  MAX_LEVELS,
  cleanDrawing,
  drawingFeatures,
  fillOf,
  hexColor,
  labelSideOf,
  levelsOf,
  resetDrawing,
  valueSideOf,
  widthOf,
  type LabelSide,
  type ValueSide,
} from './drawing-style';
import {
  DrawingTemplate,
  DrawingTemplates,
  TEMPLATE_NAME_MAX,
  applyTemplate,
  canAddTemplate,
  removeTemplate,
  renameTemplate,
  saveTemplate,
  setDefaultTemplate,
  templateName,
  templateNamed,
  templatesOf,
} from './drawing-templates';
import { roundPrice } from './practice-format';
import {
  PROFILE_ROWS_MAX,
  PROFILE_ROWS_MIN,
  PROFILE_WIDTH_MAX,
  PROFILE_WIDTH_MIN,
  type ProfileSettings,
  VALUE_AREA_MAX,
  VALUE_AREA_MIN,
  profileOf,
} from './volume-profile';
import type { ShapeDrawing } from './replay-chart';

type Tab = 'style' | 'inputs' | 'levels' | 'coords' | 'text';

/** Colors offered at a tap beside the color picker (TradingView's palette). */
export const QUICK_COLORS = ['#2962ff', '#f23645', '#089981', '#ff9800', '#9c27b0'];

/**
 * A drawing's settings (Cris, 2026-12-15), from the gear in its bar, as TradingView's dialog:
 * its label, color, lines and background, the Fibonacci levels and the prices of its points,
 * whatever its kind has. Nothing changes until "Aceptar"; "Restablecer" puts back how its tool
 * draws it, after a confirmation (Cris, 2026-12-16: against a mis-click). Moving it over or under the other drawings acts at once. A modal `<dialog>`; a
 * sheet over the whole screen on phones (indicator-settings.scss).
 */
@Component({
  selector: 'app-drawing-settings',
  imports: [ConfirmDialog, Icon, TabSlider],
  templateUrl: './drawing-settings.html',
  styleUrls: ['./indicator-settings.scss', './drawing-settings.scss'],
})
export class DrawingSettings {
  protected readonly i18n = inject(I18n);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly injector = inject(Injector);

  readonly drawing = input.required<ShapeDrawing>();
  /** Which order moves would change anything, to switch the others off. */
  readonly moves = input<Record<LayerMove, boolean> | null>(null);
  /** The user's drawing templates, every kind's (`drawing-templates.ts`). */
  readonly templates = input<DrawingTemplates>({});
  /** The templates after one was saved, renamed, removed or made default: kept at once. */
  readonly templatesChange = output<Record<string, DrawingTemplate[]>>();
  readonly saved = output<ShapeDrawing>();
  readonly moved = output<LayerMove>();
  readonly closed = output<void>();

  /** The drawing being edited; the chart only gets it on "Aceptar". */
  protected readonly draft = signal<ShapeDrawing | null>(null);
  protected readonly current = computed(() => this.draft() ?? this.drawing());
  protected readonly features = computed(() => drawingFeatures(this.drawing().kind));
  protected readonly tabs = computed<Tab[]>(() => {
    const f = this.features();
    return [
      'style',
      ...(f.profile ? (['inputs'] as Tab[]) : []),
      ...(f.levels ? (['levels'] as Tab[]) : []),
      ...(f.points || f.offset || f.stop ? (['coords'] as Tab[]) : []),
      'text',
    ];
  });
  protected readonly tab = signal<Tab>('style');
  protected readonly widths = DRAWING_WIDTHS;
  protected readonly dashes = LINE_DASHES;
  protected readonly quickColors = QUICK_COLORS;
  protected readonly sideOf = valueSideOf;
  protected readonly labelSideOf = labelSideOf;
  protected readonly labelSides = LABEL_SIDES;
  protected readonly layerMoves = LAYER_MOVES;
  protected readonly labelMax = DRAWING_LABEL_MAX;
  protected readonly maxFill = Math.round(MAX_FILL * 100);
  protected readonly widthOf = widthOf;
  protected readonly levels = computed(() => levelsOf(this.current()));
  /** A volume profile's settings, its tool's where the user left them. */
  protected readonly profile = computed(() => profileOf(this.current().profile));
  protected readonly profileLimits = {
    rows: [PROFILE_ROWS_MIN, PROFILE_ROWS_MAX],
    valueArea: [VALUE_AREA_MIN, VALUE_AREA_MAX],
    width: [PROFILE_WIDTH_MIN, PROFILE_WIDTH_MAX],
  } as const;
  /** The background's strength, in percent for the slider. */
  protected readonly fillPercent = computed(() => Math.round(fillOf(this.current()) * 100));
  /** Whether the templates' list shows (from "Plantilla" in the footer). */
  protected readonly templatesOpen = signal(false);
  /** This kind's templates, by name. */
  protected readonly kindTemplates = computed(() =>
    templatesOf(this.templates(), this.drawing().kind),
  );
  /** The name typed to save the drawing's look under. */
  protected readonly newName = signal('');
  /** The template being renamed, and the name typed for it. */
  protected readonly renaming = signal<{ id: string; name: string } | null>(null);
  protected readonly templateNameMax = TEMPLATE_NAME_MAX;
  protected readonly canSaveTemplate = computed(() =>
    canAddTemplate(this.templates(), this.drawing().kind, this.newName()),
  );
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly confirm = viewChild.required(ConfirmDialog);

  constructor() {
    afterNextRender(() => {
      const dialog = this.dialog().nativeElement;
      if (dialog.showModal) {
        dialog.showModal();
      } else {
        // Browsers (and test DOMs) without modal dialogs still show it.
        dialog.setAttribute('open', '');
      }
      this.draft.set(structuredClone(this.drawing()));
      this.host.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
    });
  }

  protected title(): string {
    const t = this.i18n.messages().chart;
    const names = t.toolNames as Record<string, string>;
    return names[this.drawing().kind] ?? names['hline'] ?? t.drawingSettings;
  }

  private edit(change: (d: ShapeDrawing) => void): void {
    const next = structuredClone(this.current());
    change(next);
    this.draft.set(next);
  }

  protected setColor(value: string): void {
    const color = hexColor(value);
    if (color) this.edit((d) => (d.color = color));
  }

  protected setWidth(value: string): void {
    this.edit((d) => (d.width = Number(value)));
  }

  protected setDash(value: string): void {
    this.edit((d) => {
      if (value === 'dashed' || value === 'dotted') d.dash = value;
      else delete d.dash;
    });
  }

  protected setFill(percent: string): void {
    const value = Number(percent);
    if (Number.isFinite(value)) this.edit((d) => (d.fill = Math.min(MAX_FILL, value / 100)));
  }

  protected setPrices(on: boolean): void {
    this.edit((d) => (d.prices = on));
  }

  protected setValuesShown(on: boolean): void {
    this.edit((d) => {
      if (on) delete d.valuesHidden;
      else d.valuesHidden = true;
    });
  }

  protected setValuesSide(side: ValueSide): void {
    this.edit((d) => (d.valuesSide = side));
  }

  protected setLocked(on: boolean): void {
    this.edit((d) => {
      if (on) d.locked = true;
      else delete d.locked;
    });
  }

  /** Changes one of a volume profile's settings; `profileOf` keeps it within its limits. */
  protected setProfile<K extends keyof ProfileSettings>(key: K, value: ProfileSettings[K]): void {
    if (typeof value === 'number' && !Number.isFinite(value)) return;
    if (typeof value === 'string' && key !== 'side' && !hexColor(value)) return;
    this.edit((d) => (d.profile = { ...profileOf(d.profile), [key]: value }));
  }

  /** A whole number typed into one of a profile's inputs; ignored while empty. */
  protected setProfileNumber(key: 'rows' | 'valueArea' | 'width', raw: string): void {
    if (raw.trim() === '') return;
    const value = Number(raw);
    if (Number.isFinite(value)) this.setProfile(key, Math.round(value));
  }

  private editLevel(i: number, change: (l: DrawingLevel) => void): void {
    this.edit((d) => {
      const levels = levelsOf(d);
      if (!levels[i]) return;
      change(levels[i]);
      d.levels = levels;
    });
  }

  protected setLevelOn(i: number, on: boolean): void {
    this.editLevel(i, (l) => (l.on = on));
  }

  protected setLevelRatio(i: number, raw: string): void {
    const value = Number(raw);
    if (raw.trim() !== '' && Number.isFinite(value) && Math.abs(value) <= 100) {
      this.editLevel(i, (l) => (l.ratio = Math.round(value * 10_000) / 10_000));
    }
  }

  protected setLevelColor(i: number, value: string): void {
    const color = hexColor(value);
    if (color) this.editLevel(i, (l) => (l.color = color));
  }

  protected canAddLevel(): boolean {
    return this.levels().length < MAX_LEVELS;
  }

  /** A new level after the last one, half a step further. */
  protected addLevel(): void {
    this.edit((d) => {
      const levels = levelsOf(d);
      if (levels.length >= MAX_LEVELS) return;
      const last = levels.at(-1)?.ratio ?? 0;
      levels.push({ ratio: Math.round((last + 0.5) * 10_000) / 10_000, color: null, on: true });
      d.levels = levels;
    });
  }

  protected removeLevel(i: number): void {
    this.edit((d) => {
      const levels = levelsOf(d);
      if (levels.length <= 1) return;
      levels.splice(i, 1);
      d.levels = levels;
    });
  }

  /** What each point is called: a position's entry and target, else its number. */
  protected pointName(i: number): string {
    const t = this.i18n.messages().chart.drawingDialog;
    if (this.features().stop) return i === 0 ? t.entry : t.target;
    return t.point(i + 1);
  }

  /** The points whose price can be set: a position's second point is its target. */
  protected pointIndexes(): number[] {
    return this.features().points ? this.current().points.map((_, i) => i) : [];
  }

  protected setPointPrice(i: number, raw: string): void {
    const value = Number(raw);
    if (raw.trim() === '' || !Number.isFinite(value)) return;
    this.edit((d) => {
      if (d.points[i]) d.points[i] = { ...d.points[i], price: roundPrice(value) };
    });
  }

  /** A position's stop loss, its entry while it has none. */
  protected stopPrice(): number {
    const d = this.current();
    return d.stop ?? d.points[0]?.price ?? 0;
  }

  protected setStop(raw: string): void {
    const value = Number(raw);
    if (raw.trim() !== '' && Number.isFinite(value)) this.edit((d) => (d.stop = roundPrice(value)));
  }

  protected setOffset(raw: string): void {
    const value = Number(raw);
    if (raw.trim() !== '' && Number.isFinite(value)) {
      this.edit((d) => (d.offset = roundPrice(value)));
    }
  }

  /** Where a line writes its label: on it (the default, kept as nothing), above or below. */
  protected setLabelSide(side: LabelSide): void {
    this.edit((d) => {
      if (side === 'above' || side === 'below') d.labelSide = side;
      else delete d.labelSide;
    });
  }

  /** The label as typed; spaces are tidied on "Aceptar". */
  protected setLabel(raw: string): void {
    this.edit((d) => (d.label = raw.slice(0, DRAWING_LABEL_MAX)));
  }

  protected canMove(move: LayerMove): boolean {
    return this.moves()?.[move] ?? true;
  }

  /** Puts back how its tool draws it, once the user confirms (it still needs "Aceptar"). */
  protected async reset(): Promise<void> {
    const t = this.i18n.messages().chart.drawingDialog;
    const ok = await this.confirm().ask({
      title: t.resetTitle,
      message: t.resetText(this.title()),
      confirm: t.reset,
      icon: 'restart',
    });
    if (ok) this.draft.set(resetDrawing(this.current()));
  }

  /**
   * Saves how the drawing looks now as a template of its kind (Alejandro Peredo via Cris,
   * 2026-12-17). A template of the same name is rewritten after a confirmation.
   */
  protected async saveTemplate(): Promise<void> {
    const name = templateName(this.newName());
    const kind = this.drawing().kind;
    if (!name || !canAddTemplate(this.templates(), kind, name)) return;
    const same = templateNamed(this.templates(), kind, name);
    if (same) {
      const t = this.i18n.messages().chart.drawingDialog.templates;
      const ok = await this.confirm().ask({
        title: t.replaceTitle,
        message: t.replaceText(same.name),
        confirm: t.replace,
        icon: 'restart',
      });
      if (!ok) return;
    }
    this.templatesChange.emit(saveTemplate(this.templates(), cleanDrawing(this.current()), name));
    this.newName.set('');
  }

  /** Gives the drawing a template's look; like "Restablecer", it still needs "Aceptar". */
  protected applyTemplate(template: DrawingTemplate): void {
    this.draft.set(applyTemplate(this.current(), template));
    this.templatesOpen.set(false);
  }

  /** Makes a template the one new drawings of its kind start with, or stops it being so. */
  protected toggleDefault(template: DrawingTemplate): void {
    const kind = this.drawing().kind;
    this.templatesChange.emit(
      setDefaultTemplate(this.templates(), kind, template.isDefault ? null : template.id),
    );
  }

  protected startRename(template: DrawingTemplate): void {
    this.renaming.set({ id: template.id, name: template.name });
    afterNextRender(
      () => this.host.querySelector<HTMLInputElement>('[data-testid="template-rename"]')?.focus(),
      { injector: this.injector },
    );
  }

  /** Whether the name typed for the template being renamed can be kept. */
  protected canRename(): boolean {
    const r = this.renaming();
    if (!r) return false;
    const name = templateName(r.name);
    const taken = templateNamed(this.templates(), this.drawing().kind, name);
    return !!name && (!taken || taken.id === r.id);
  }

  protected finishRename(): void {
    const r = this.renaming();
    if (!r || !this.canRename()) return;
    this.templatesChange.emit(renameTemplate(this.templates(), this.drawing().kind, r.id, r.name));
    this.renaming.set(null);
  }

  protected renameKey(event: KeyboardEvent): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      this.finishRename();
    } else if (event.key === 'Escape') {
      // Escape leaves the name as it was, without closing the whole dialog.
      event.preventDefault();
      event.stopPropagation();
      this.renaming.set(null);
    }
  }

  /** Deletes a template, once the user confirms. */
  protected async removeTemplate(template: DrawingTemplate): Promise<void> {
    const t = this.i18n.messages().chart.drawingDialog.templates;
    const ok = await this.confirm().ask({
      title: t.removeTitle,
      message: t.removeText(template.name),
      confirm: t.remove,
      tone: 'danger',
    });
    if (ok) {
      this.templatesChange.emit(removeTemplate(this.templates(), this.drawing().kind, template.id));
    }
  }

  protected accept(): void {
    const next = cleanDrawing(this.current());
    const label = (next.label ?? '').replace(/\s+/g, ' ').trim();
    if (label) next.label = label;
    else delete next.label;
    this.saved.emit(next);
  }

  /** A click on the backdrop (the dialog itself, outside its content) closes it. */
  protected backdropClick(event: MouseEvent): void {
    if (event.target === this.dialog().nativeElement) {
      this.closed.emit();
    }
  }

  /** Arrow keys move between the tabs, as in a tab list. */
  protected tabKey(event: KeyboardEvent): void {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const tabs = this.tabs();
    const i = (tabs.indexOf(this.tab()) + step + tabs.length) % tabs.length;
    this.tab.set(tabs[i]);
    this.host.querySelectorAll<HTMLElement>('[role="tab"]')[i]?.focus();
  }
}
