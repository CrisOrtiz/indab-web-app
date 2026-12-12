import { DecimalPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { I18n } from '../../../core/i18n/i18n.service';
import { LocalDatePipe } from '../../../core/i18n/local-date.pipe';
import { CursorPages } from '../../../shared/pager/cursor-pages';
import { PAGE_SIZES, Pager, storedPageSize } from '../../../shared/pager/pager';
import { EvaluationService, StudentOption } from '../../evaluations/evaluation.service';
import {
  TradeLogCursor,
  TradeLogEntry,
  TradeLogService,
  entryLots,
  symbolsByTrade,
} from './trade-log.service';

/** Entries per page until the superadmin picks another size (Cris, 2026-12-12). */
const PAGE_SIZE = 20;

/**
 * `/superadmin/trade-log` (the superadmin): every order, close, SL/TP change and cancel sent from "Operar",
 * refused ones included, newest first (Cris, 2026-12-09). Read only: the server writes it.
 */
@Component({
  selector: 'app-trade-log',
  imports: [DecimalPipe, LocalDatePipe, Pager, RouterLink],
  templateUrl: './trade-log.html',
  styleUrls: [
    '../../admin/admin.scss',
    '../../../shared/pager/_list-filters.scss',
    './trade-log.scss',
  ],
})
export class TradeLog {
  private readonly service = inject(TradeLogService);
  private readonly directory = inject(EvaluationService);
  protected readonly i18n = inject(I18n);

  protected readonly people = signal<StudentOption[]>([]);
  private readonly names = computed(
    () => new Map(this.people().map((p) => [p.uid, `${p.name} · ${p.email}`])),
  );
  protected readonly uid = signal('');
  protected readonly failed = signal(false);
  protected readonly sizes = PAGE_SIZES;
  protected readonly size = storedPageSize('indab.tradeLog.pageSize', PAGE_SIZE);
  protected readonly pages = new CursorPages<TradeLogEntry, TradeLogCursor>((after) =>
    this.service.page(this.uid(), this.size(), after),
  );
  private readonly trades = computed(() => symbolsByTrade(this.pages.items()));

  constructor() {
    void this.directory
      .assignable()
      .then((people) => this.people.set(people))
      .catch(() => undefined);
    void this.show(this.pages.first());
  }

  protected pickUser(uid: string): void {
    this.uid.set(uid);
    void this.show(this.pages.first());
  }

  protected setSize(size: number): void {
    this.size.set(size);
    void this.show(this.pages.first());
  }

  protected next(): void {
    void this.show(this.pages.next());
  }

  protected previous(): void {
    void this.show(this.pages.previous());
  }

  protected refresh(): void {
    void this.show(this.pages.first());
  }

  private async show(load: Promise<void>): Promise<void> {
    try {
      await load;
      this.failed.set(false);
    } catch {
      this.failed.set(true);
    }
  }

  protected nameOf(uid: string): string {
    return this.names().get(uid) ?? uid;
  }

  /** The order that opened this entry's position or order, if it is on the page. */
  private opener(e: TradeLogEntry): TradeLogEntry | undefined {
    if (e.action === 'order') return e;
    const key = e.positionId ? `${e.ctid}:p${e.positionId}` : `${e.ctid}:o${e.orderId}`;
    return this.trades().get(key);
  }

  protected symbolOf(e: TradeLogEntry): string | null {
    return this.opener(e)?.symbolName ?? null;
  }

  protected lotsOf(e: TradeLogEntry): number | null {
    return entryLots({ ...e, lotSize: e.lotSize ?? this.opener(e)?.lotSize });
  }
}
