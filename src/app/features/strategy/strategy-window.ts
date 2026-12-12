import {
  Component,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { AuthService } from '../../core/auth/auth.service';
import { I18n } from '../../core/i18n/i18n.service';
import {
  OFFICIAL_SLOTS,
  SOURCE_FILE_MAX,
  SOURCE_RULES_MAX,
  SOURCE_TEXT_MAX,
  STRATEGY_SLOTS,
  type StrategyRule,
  type StrategySource,
} from '../../core/models/strategy';
import { pdfText } from './strategy-pdf';
import { StrategyService } from './strategy.service';

/** Which source the right side shows, or the form for a new one. */
type Pane =
  | { kind: 'source'; official: boolean; id: string }
  | { kind: 'form'; official: boolean; type: 'text' | 'note' }
  | null;

/** What the window tells the chart once it closes: how many sources the AI will use. */
export interface StrategyCounts {
  own: number;
  official: number;
}

/**
 * "Mi estrategia" (Cris, 2026-12-12, like NotebookLM): the user's sources for the chart AI (a
 * PDF's text, pasted text or a note; up to five) and INDAB's official ones, each with the
 * summary and rules the AI took from it. Admins add and publish INDAB's here too.
 */
@Component({
  selector: 'app-strategy-window',
  imports: [DecimalPipe],
  templateUrl: './strategy-window.html',
  styleUrls: ['../practice/chart-window.scss', './strategy-window.scss'],
})
export class StrategyWindow {
  protected readonly i18n = inject(I18n);
  private readonly strategy = inject(StrategyService);
  protected readonly auth = inject(AuthService);
  readonly closed = output<StrategyCounts>();

  protected readonly own = signal<StrategySource[] | null>(null);
  protected readonly official = signal<StrategySource[]>([]);
  protected readonly useOfficial = signal(true);
  protected readonly loadFailed = signal(false);
  protected readonly pane = signal<Pane>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly showText = signal(false);
  protected readonly confirming = signal(false);
  /** The rules being edited (of the source shown), and whether they were saved. */
  protected readonly rules = signal<StrategyRule[]>([]);
  protected readonly rulesDirty = signal(false);
  protected readonly rulesSaved = signal(false);
  /** The form of a new text or note. */
  protected readonly formTitle = signal('');
  protected readonly formText = signal('');
  /** The PDF goes to the official list (admins) or the user's. */
  private pdfOfficial = false;

  protected readonly max = STRATEGY_SLOTS.length;
  protected readonly textMax = SOURCE_TEXT_MAX;
  protected readonly rulesMax = SOURCE_RULES_MAX;
  protected readonly isAdmin = this.auth.isAdmin;
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly file = viewChild.required<ElementRef<HTMLInputElement>>('file');

  /** Share of the space the user's sources take (characters of text). */
  protected readonly usedPercent = computed(() => {
    const total = (this.own() ?? []).reduce((s, x) => s + x.text.length, 0);
    return Math.round((total / (SOURCE_TEXT_MAX * this.max)) * 100);
  });
  protected readonly full = computed(() => (this.own()?.length ?? 0) >= this.max);
  protected readonly officialFull = computed(() => this.official().length >= OFFICIAL_SLOTS.length);
  /** The source shown on the right. */
  protected readonly current = computed(() => {
    const pane = this.pane();
    if (pane?.kind !== 'source') return null;
    const list = pane.official ? this.official() : (this.own() ?? []);
    return list.find((s) => s.id === pane.id) ?? null;
  });
  protected readonly currentOfficial = computed(() => {
    const pane = this.pane();
    return pane?.kind === 'source' && pane.official;
  });
  /** Users edit their own sources; admins INDAB's too. */
  protected readonly editable = computed(() => !this.currentOfficial() || this.isAdmin());

  constructor() {
    afterNextRender(() => {
      const dialog = this.dialog().nativeElement;
      if (dialog.showModal) dialog.showModal();
      else dialog.setAttribute('open', '');
    });
    void this.load();
  }

  private async load(): Promise<void> {
    this.loadFailed.set(false);
    try {
      const [own, official, useOfficial] = await Promise.all([
        this.strategy.list(),
        this.strategy.list(true).catch(() => [] as StrategySource[]),
        this.strategy.useOfficial().catch(() => true),
      ]);
      this.own.set(own);
      this.official.set(official);
      this.useOfficial.set(useOfficial);
      const pane = this.pane();
      if (pane?.kind === 'source') this.show(pane.official, pane.id, true);
    } catch {
      this.loadFailed.set(true);
      this.own.set([]);
    }
  }

  protected close(): void {
    const enabled = (list: StrategySource[]) => list.filter((s) => s.enabled).length;
    this.closed.emit({
      own: enabled(this.own() ?? []),
      official: this.useOfficial() ? enabled(this.official()) : 0,
    });
  }

  protected backdropClick(event: MouseEvent): void {
    if (event.target === this.dialog().nativeElement) this.close();
  }

  /** Shows a source on the right (on a phone, instead of the list). */
  protected show(official: boolean, id: string, keepView = false): void {
    if (!keepView) {
      this.showText.set(false);
      this.confirming.set(false);
      this.rulesSaved.set(false);
    }
    this.error.set(null);
    this.pane.set({ kind: 'source', official, id });
    const source = this.current();
    if (!keepView || !this.rulesDirty()) {
      this.rules.set(source ? source.rules.map((r) => ({ ...r })) : []);
      this.rulesDirty.set(false);
    }
  }

  protected back(): void {
    this.pane.set(null);
    this.error.set(null);
  }

  protected openForm(type: 'text' | 'note', official = false): void {
    if (!official && this.full()) {
      this.error.set(this.i18n.messages().chart.strategy.errors.full(this.max));
      return;
    }
    this.error.set(null);
    this.formTitle.set('');
    this.formText.set('');
    this.pane.set({ kind: 'form', official, type });
  }

  protected pickPdf(official = false): void {
    if (!official && this.full()) {
      this.error.set(this.i18n.messages().chart.strategy.errors.full(this.max));
      return;
    }
    this.pdfOfficial = official;
    this.file().nativeElement.click();
  }

  protected async onFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const t = this.i18n.messages().chart.strategy.errors;
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      this.error.set(t.notPdf);
      return;
    }
    if (file.size > SOURCE_FILE_MAX) {
      this.error.set(t.tooBig);
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      const { text, pages } = await pdfText(new Uint8Array(await file.arrayBuffer()));
      if (!text.trim()) {
        this.error.set(t.noText);
        return;
      }
      const title = file.name.replace(/\.pdf$/i, '');
      await this.save({ title, kind: 'pdf', text, pages }, this.pdfOfficial);
    } catch {
      this.error.set(t.generic);
    } finally {
      this.busy.set(false);
    }
  }

  protected async submitForm(event: Event): Promise<void> {
    event.preventDefault();
    const pane = this.pane();
    const title = this.formTitle().trim();
    const text = this.formText().trim();
    if (pane?.kind !== 'form' || !title || !text || this.busy()) return;
    this.busy.set(true);
    try {
      await this.save({ title, kind: pane.type, text, pages: 0 }, pane.official);
    } catch {
      this.error.set(this.i18n.messages().chart.strategy.errors.generic);
    } finally {
      this.busy.set(false);
    }
  }

  /** Stores the source, shows it reading, then asks the AI for its summary and rules. */
  private async save(
    source: { title: string; kind: 'pdf' | 'text' | 'note'; text: string; pages: number },
    official: boolean,
  ): Promise<void> {
    const list = official ? this.official() : (this.own() ?? []);
    const id = await this.strategy.add(
      source,
      list.map((s) => s.id),
      official,
    );
    const added: StrategySource = {
      id,
      ...source,
      text: source.text.slice(0, SOURCE_TEXT_MAX),
      enabled: true,
      status: 'pending',
      summary: '',
      rules: [],
    };
    const update = (l: StrategySource[]) => [...l, added].sort((a, b) => a.id.localeCompare(b.id));
    if (official) this.official.update(update);
    else this.own.update((l) => update(l ?? []));
    this.show(official, id);
    void this.digest(official, id);
  }

  protected async digest(official: boolean, id: string): Promise<void> {
    this.patch(official, id, { status: 'pending' });
    try {
      await this.strategy.digest(id, this.i18n.language().slice(0, 2), official);
    } catch {
      this.error.set(this.i18n.messages().chart.strategy.errors.busy);
    }
    await this.load();
  }

  private patch(official: boolean, id: string, changes: Partial<StrategySource>): void {
    const apply = (l: StrategySource[]) => l.map((s) => (s.id === id ? { ...s, ...changes } : s));
    if (official) this.official.update(apply);
    else this.own.update((l) => apply(l ?? []));
  }

  protected async toggle(source: StrategySource, official: boolean): Promise<void> {
    const enabled = !source.enabled;
    this.patch(official, source.id, { enabled });
    try {
      await this.strategy.update(source.id, { enabled }, official);
    } catch {
      this.patch(official, source.id, { enabled: !enabled });
      this.error.set(this.i18n.messages().chart.strategy.errors.generic);
    }
  }

  protected async toggleOfficial(): Promise<void> {
    const on = !this.useOfficial();
    this.useOfficial.set(on);
    try {
      await this.strategy.setUseOfficial(on);
    } catch {
      this.useOfficial.set(!on);
      this.error.set(this.i18n.messages().chart.strategy.errors.generic);
    }
  }

  protected async rename(value: string): Promise<void> {
    const source = this.current();
    const title = value.trim();
    if (!source || !title || title === source.title || !this.editable()) return;
    const official = this.currentOfficial();
    this.patch(official, source.id, { title });
    await this.strategy.update(source.id, { title }, official).catch(() => {
      this.patch(official, source.id, { title: source.title });
      this.error.set(this.i18n.messages().chart.strategy.errors.generic);
    });
  }

  protected editRule(index: number, text: string): void {
    this.rules.update((list) => list.map((r, i) => (i === index ? { ...r, text } : r)));
    this.rulesDirty.set(true);
    this.rulesSaved.set(false);
  }

  protected addRule(): void {
    if (this.rules().length >= SOURCE_RULES_MAX) return;
    this.rules.update((list) => [...list, { text: '', page: null }]);
    this.rulesDirty.set(true);
    this.rulesSaved.set(false);
  }

  protected removeRule(index: number): void {
    this.rules.update((list) => list.filter((_, i) => i !== index));
    this.rulesDirty.set(true);
    this.rulesSaved.set(false);
  }

  protected async saveRules(): Promise<void> {
    const source = this.current();
    if (!source) return;
    const official = this.currentOfficial();
    const rules = this.rules()
      .map((r) => ({ text: r.text.trim().slice(0, 300), page: r.page }))
      .filter((r) => r.text);
    this.busy.set(true);
    try {
      await this.strategy.update(source.id, { rules }, official);
      this.patch(official, source.id, { rules });
      this.rules.set(rules);
      this.rulesDirty.set(false);
      this.rulesSaved.set(true);
    } catch {
      this.error.set(this.i18n.messages().chart.strategy.errors.generic);
    } finally {
      this.busy.set(false);
    }
  }

  protected async remove(): Promise<void> {
    const source = this.current();
    if (!source) return;
    const official = this.currentOfficial();
    this.busy.set(true);
    try {
      await this.strategy.remove(source.id, official);
      const drop = (l: StrategySource[]) => l.filter((s) => s.id !== source.id);
      if (official) this.official.update(drop);
      else this.own.update((l) => drop(l ?? []));
      this.pane.set(null);
    } catch {
      this.error.set(this.i18n.messages().chart.strategy.errors.generic);
    } finally {
      this.busy.set(false);
      this.confirming.set(false);
    }
  }

  protected isCurrent(official: boolean, id: string): boolean {
    const pane = this.pane();
    return pane?.kind === 'source' && pane.official === official && pane.id === id;
  }

  protected metaOf(source: StrategySource): string {
    const t = this.i18n.messages().chart.strategy.meta;
    const kind = source.kind === 'pdf' ? t.pdf(source.pages) : t[source.kind];
    const state =
      source.status === 'pending'
        ? t.reading
        : source.status === 'failed'
          ? t.failed
          : t.rules(source.rules.length);
    return `${kind} · ${state}`;
  }
}
