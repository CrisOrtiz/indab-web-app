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
import type { Tool, ToolGroup } from './replay-chart';

/**
 * Words a tool is also found by, in any language: the names traders know it by on TradingView
 * (Cris, 2026-12-16: Alejandro looked for "fixed range volume profile" in Spanish).
 */
export const TOOL_KEYWORDS: Partial<Record<Tool, string>> = {
  vprofile:
    'fixed range volume profile frvp vp perfil de volumen de rango fijo perfil de volume de intervalo fixo poc',
};

/** The section shown: favourites, every tool, or one of TradingView's groups. */
export type DrawingSection = 'favorites' | 'all' | ToolGroup;

/**
 * The drawing tools in a window (Cris, 2026-12-11, instead of TradingView's side bar): a
 * search, the groups on the left (on a phone, chips on top) and every tool with a star. A tap
 * on a tool picks it and closes the window; starred tools also show in a bar on the chart.
 */
@Component({
  selector: 'app-drawings-window',
  imports: [NgTemplateOutlet],
  templateUrl: './drawings-window.html',
  styleUrl: './chart-window.scss',
})
export class DrawingsWindow {
  protected readonly i18n = inject(I18n);
  readonly groups = input.required<readonly { group: ToolGroup; tools: Tool[] }[]>();
  /** The tool that is on, marked in the list. */
  readonly tool = input<Tool | null>(null);
  readonly favorites = input<readonly Tool[]>([]);
  /** Whether there are drawings to clear. */
  readonly hasDrawings = input(false);
  /** Whether the starred tools' bar shows on the chart. */
  readonly barShown = input(true);
  readonly barToggled = output<boolean>();
  /** The chart's icons, one per tool. */
  readonly icon = input<TemplateRef<unknown> | null>(null);
  readonly picked = output<Tool>();
  readonly favoriteToggled = output<Tool>();
  readonly cleared = output<void>();
  readonly closed = output<void>();

  protected readonly query = signal('');
  protected readonly section = signal<DrawingSection | null>(null);
  /** Opens on the favourites once there are any, else on every tool. */
  protected readonly shownSection = computed<DrawingSection>(
    () => this.section() ?? (this.favorites().length ? 'favorites' : 'all'),
  );
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly search = viewChild.required<ElementRef<HTMLInputElement>>('search');

  /** Sections of tools to list: the search's matches by group, or the section picked. */
  protected readonly shown = computed<{ group: ToolGroup | null; tools: Tool[] }[]>(() => {
    const query = this.query();
    const t = this.i18n.messages().chart;
    if (query.trim()) {
      return this.groups()
        .map(({ group, tools }) => ({
          group,
          tools: tools.filter((tool) =>
            matchesQuery(query, t.toolNames[tool], t.toolGroups[group], TOOL_KEYWORDS[tool] ?? ''),
          ),
        }))
        .filter((section) => section.tools.length);
    }
    const section = this.shownSection();
    if (section === 'favorites') {
      return this.favorites().length ? [{ group: null, tools: [...this.favorites()] }] : [];
    }
    if (section === 'all') return this.groups().map((g) => ({ ...g }));
    return this.groups().filter((g) => g.group === section);
  });

  constructor() {
    returnFocusOnDestroy();
    afterNextRender(() => {
      const dialog = this.dialog().nativeElement;
      if (dialog.showModal) dialog.showModal();
      else dialog.setAttribute('open', '');
      if (globalThis.matchMedia?.('(hover: hover) and (pointer: fine)').matches) {
        this.search().nativeElement.focus();
      }
    });
  }

  protected pickSection(section: DrawingSection): void {
    this.section.set(section);
    this.query.set('');
  }

  protected isFavorite(tool: Tool): boolean {
    return this.favorites().includes(tool);
  }

  protected backdropClick(event: MouseEvent): void {
    if (event.target === this.dialog().nativeElement) this.closed.emit();
  }
}
