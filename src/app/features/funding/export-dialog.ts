import { Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { AuthService } from '../../core/auth/auth.service';
import { I18n } from '../../core/i18n/i18n.service';
import { FundingAccount, INVESTOR_MOVES, MOVE_TYPES, MoveType } from '../../core/models/funding';
import { TimeZoneService } from '../../core/time-zone/time-zone.service';
import {
  REPORT_SECTIONS,
  ReportLabels,
  ReportSection,
  investorKey,
  investorNames,
} from './export/funding-report';
import type { WorkbookLabels } from './export/funding-workbook';
import { closeDialog, monthDate, openDialog } from './funding-format';
import { Icon } from '../../shared/icon/icon';
import { PdfPreview } from './pdf-preview';
import { addMonths, dateIn, monthOf } from './funding-metrics';

const SECTIONS = REPORT_SECTIONS;
/** What a one-investor report can show; the rest would tell them about others. */
// No chart: the account's curve would show how the whole account did (Cris, 2026-12-07).
const INVESTOR_SECTIONS: ReadonlySet<ReportSection> = new Set(['months', 'moves']);

/**
 * Exports funded accounts (Cris, 2026-12-07): an Excel workbook with formulas, to keep a
 * backup, and a PDF report with filters, to show investors. Both are made in the browser
 * ($0), and their libraries load only when a file is asked for.
 */
@Component({
  selector: 'app-export-dialog',
  imports: [Icon, PdfPreview],
  templateUrl: './export-dialog.html',
  styleUrl: './export-dialog.scss',
})
export class ExportDialog {
  protected readonly i18n = inject(I18n);
  private readonly auth = inject(AuthService);
  private readonly zones = inject(TimeZoneService);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly previewer = viewChild.required(PdfPreview);

  protected readonly sectionKeys = SECTIONS;
  protected readonly accounts = signal<FundingAccount[]>([]);
  protected readonly picked = signal<ReadonlySet<string>>(new Set());
  protected readonly from = signal('');
  protected readonly to = signal('');
  protected readonly title = signal('');
  protected readonly preparedFor = signal('');
  protected readonly sections = signal<ReadonlySet<ReportSection>>(new Set(SECTIONS));
  /** Which money moves the report lists (Cris, 2026-12-07). */
  protected readonly moveTypes = signal<ReadonlySet<MoveType>>(new Set(MOVE_TYPES));
  protected readonly notes = signal(false);
  protected readonly hideFirm = signal(false);
  /** One investor's name, or '' for the full report. */
  protected readonly investor = signal('');
  /** General report or one for an investor (Cris, 2026-12-07). */
  protected readonly mode = signal<'general' | 'investor'>('general');
  protected readonly busy = signal<'excel' | 'pdf' | 'preview' | null>(null);
  private previewed: { blob: Blob; name: string } | null = null;
  protected readonly failed = signal(false);

  private readonly today = signal(dateIn(this.zones.zone()));
  protected readonly chosen = computed(() =>
    this.accounts().filter((a) => this.picked().has(a.id)),
  );
  /** Every month from the earliest account's start to this one, newest first. */
  protected readonly months = computed(() => {
    const starts = this.accounts().flatMap((a) => [a.startDate, ...Object.keys(a.days ?? {})]);
    const now = monthOf(this.today());
    let month = starts.length ? monthOf(starts.sort()[0]) : now;
    if (month > now) month = now;
    const list: string[] = [];
    for (let guard = 0; month <= now && guard < 240; guard++) {
      list.push(month);
      month = addMonths(month, 1);
    }
    return list.reverse();
  });
  /** Investors of the ticked accounts, by name. */
  protected readonly investors = computed(() => investorNames(this.chosen()));
  /** The accounts the PDF covers: with one investor, only those they put money in. */
  protected readonly reportAccounts = computed(() => {
    const name = this.investor();
    if (!name) return this.chosen();
    const key = investorKey(name);
    return this.chosen().filter((a) => a.sources?.some((s) => investorKey(s.name) === key));
  });
  /** Move types worth offering: investor ones only with investors, and only those for one. */
  protected readonly moveChoices = computed<readonly MoveType[]>(() => {
    if (this.investor()) return INVESTOR_MOVES;
    return this.investors().length
      ? MOVE_TYPES
      : MOVE_TYPES.filter((t) => !INVESTOR_MOVES.includes(t));
  });
  protected readonly periodValid = computed(() => !!this.from() && this.from() <= this.to());

  protected readonly monthLabel = (month: string) =>
    new Intl.DateTimeFormat(this.i18n.language(), {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(monthDate(month));

  /** Opens with these accounts, `only` ticked if given (else all). */
  open(accounts: FundingAccount[], only?: string): void {
    this.accounts.set(accounts);
    this.picked.set(new Set(only ? [only] : accounts.map((a) => a.id)));
    this.today.set(dateIn(this.zones.zone()));
    const months = this.months();
    this.to.set(months[0]);
    // The last three months by default, or since the first one.
    this.from.set(months[Math.min(2, months.length - 1)]);
    this.title.set(this.i18n.messages().funding.export.reportTitleDefault);
    this.investor.set('');
    this.mode.set('general');
    this.preparedFor.set('');
    this.failed.set(false);
    openDialog(this.dialog().nativeElement);
  }

  close(): void {
    closeDialog(this.dialog().nativeElement);
  }

  protected backdropClick(event: MouseEvent): void {
    if (event.target === this.dialog().nativeElement && !this.busy()) this.close();
  }

  protected toggle(id: string, on: boolean): void {
    const next = new Set(this.picked());
    if (on) next.add(id);
    else next.delete(id);
    this.picked.set(next);
    this.dropMissingInvestor();
  }

  /** Forgets the investor once no ticked account has them. */
  private dropMissingInvestor(): void {
    const name = this.investor();
    if (name && !this.investors().some((n) => investorKey(n) === investorKey(name))) {
      this.pickInvestor('');
      this.mode.set('general');
    }
  }

  protected setMode(mode: 'general' | 'investor'): void {
    if (mode === 'investor' && !this.investors().length) return;
    this.mode.set(mode);
    this.pickInvestor(mode === 'investor' ? this.investors()[0] : '');
  }

  /** The section boxes this kind of report offers. */
  protected readonly sectionChoices = computed(() =>
    this.investor() ? SECTIONS.filter((k) => INVESTOR_SECTIONS.has(k)) : SECTIONS,
  );

  protected pickAll(on: boolean): void {
    this.picked.set(new Set(on ? this.accounts().map((a) => a.id) : []));
    this.dropMissingInvestor();
  }

  /** Whether a section checkbox can be used (one-investor reports leave most out). */
  protected sectionOpen(key: ReportSection): boolean {
    return !this.investor() || INVESTOR_SECTIONS.has(key);
  }

  protected pickInvestor(name: string): void {
    const previous = this.investor();
    this.investor.set(name);
    // "Prepared for" follows the investor unless the user wrote something else.
    if (!this.preparedFor().trim() || this.preparedFor() === previous) {
      this.preparedFor.set(name);
    }
  }

  protected toggleSection(key: ReportSection, on: boolean): void {
    const next = new Set(this.sections());
    if (on) next.add(key);
    else next.delete(key);
    this.sections.set(next);
  }

  protected toggleMoveType(type: MoveType, on: boolean): void {
    const next = new Set(this.moveTypes());
    if (on) next.add(type);
    else next.delete(type);
    this.moveTypes.set(next);
  }

  private traderName(): string {
    const accounts = this.chosen();
    const owner = accounts[0]?.ownerId;
    if (owner && owner === this.auth.user()?.uid) {
      return this.auth.profile()?.displayName || accounts[0].ownerName;
    }
    return accounts[0]?.ownerName ?? '';
  }

  private labels(): WorkbookLabels {
    const t = this.i18n.messages().funding;
    return {
      ...t.export.excel,
      kinds: t.kinds,
      statuses: t.statuses,
      modes: t.form.sourceModes,
      moveTypes: t.moves.types,
    };
  }

  protected async excel(): Promise<void> {
    if (this.busy() || !this.chosen().length) return;
    await this.run('excel', async () => {
      const { fundingWorkbook } = await import('./export/funding-workbook');
      const bytes = fundingWorkbook({
        accounts: this.chosen(),
        today: this.today(),
        traderName: this.traderName(),
        labels: this.labels(),
      });
      download(
        new Blob([bytes as BlobPart], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        }),
        `${this.fileName()}.xlsx`,
      );
    });
  }

  /** Builds the PDF with the chosen options. */
  private async makePdf(): Promise<Blob> {
    const t = this.i18n.messages().funding.export;
    const [{ fundingReport }, logo] = await Promise.all([
      import('./export/funding-report'),
      loadLogo(),
    ]);
    const investor = this.investor();
    const workbook = this.labels();
    const labels: ReportLabels = {
      ...t.pdf,
      columns: workbook.columns,
      kinds: workbook.kinds,
      statuses: workbook.statuses,
      modes: workbook.modes,
      yes: workbook.yes,
      no: workbook.no,
      total: workbook.total,
      traderKeeps: workbook.traderKeeps,
      moveTypes: workbook.moveTypes,
    };
    const doc = await fundingReport({
      accounts: this.reportAccounts(),
      options: {
        title: this.title().trim() || t.reportTitleDefault,
        preparedFor: this.preparedFor().trim(),
        from: this.from(),
        to: this.to(),
        sections: investor
          ? new Set([...this.sections()].filter((k) => INVESTOR_SECTIONS.has(k)))
          : this.sections(),
        moveTypes: this.moveTypes(),
        notes: this.notes(),
        hideFirm: this.hideFirm(),
        investor: investor || undefined,
      },
      labels,
      traderName: this.traderName(),
      today: this.today(),
      locale: this.i18n.language(),
      logo,
    });
    return doc.output('blob');
  }

  protected async pdf(): Promise<void> {
    if (this.busy() || !this.reportAccounts().length || !this.periodValid()) return;
    await this.run('pdf', async () => {
      download(await this.makePdf(), `${this.fileName()}.pdf`);
    });
  }

  /** Shows the PDF in the preview before it is downloaded (Cris, 2026-12-07). */
  protected async preview(): Promise<void> {
    if (this.busy() || !this.reportAccounts().length || !this.periodValid()) return;
    await this.run('preview', async () => {
      const blob = await this.makePdf();
      this.previewed = { blob, name: `${this.fileName()}.pdf` };
      void this.previewer().open(new Uint8Array(await blob.arrayBuffer()));
    });
  }

  /** Downloads the PDF that is being previewed. */
  protected downloadPreviewed(): void {
    if (this.previewed) download(this.previewed.blob, this.previewed.name);
  }

  private async run(kind: 'excel' | 'pdf' | 'preview', work: () => Promise<void>): Promise<void> {
    this.busy.set(kind);
    this.failed.set(false);
    try {
      await work();
    } catch (error) {
      console.error(error);
      this.failed.set(true);
    } finally {
      this.busy.set(null);
    }
  }

  /** "indab-fondeos-ftmo-10k-2026-12-07" for one account, without the name for several. */
  private fileName(): string {
    const base = this.i18n.messages().funding.export.fileName;
    const chosen = this.chosen();
    const slug =
      chosen.length === 1
        ? chosen[0].name
            .normalize('NFD')
            .replace(/[̀-ͯ]/g, '')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '')
        : '';
    return [base, slug, this.today()].filter(Boolean).join('-');
  }
}

/** Saves a file the browser made. */
function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** The INDAB logo as a data URL for the PDF, or undefined if it does not load. */
async function loadLogo(): Promise<string | undefined> {
  try {
    const response = await fetch('/logo.jpg');
    if (!response.ok) return undefined;
    const blob = await response.blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : undefined);
      reader.onerror = () => resolve(undefined);
      reader.readAsDataURL(blob);
    });
  } catch {
    return undefined;
  }
}
