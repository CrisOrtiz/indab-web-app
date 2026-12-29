import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { I18n } from '../../../core/i18n/i18n.service';
import { LocalDatePipe } from '../../../core/i18n/local-date.pipe';
import { AppErrorSource } from '../../../core/models/app-error';
import { ConfirmDialog } from '../../../shared/confirm-dialog/confirm-dialog';
import { CursorPages } from '../../../shared/pager/cursor-pages';
import { Pager } from '../../../shared/pager/pager';
import { environment } from '../../../../environments/environment';
import { EvaluationService, StudentOption } from '../../evaluations/evaluation.service';
import { cloudLogsUrl } from '../superadmin';
import { AppErrorCursor, AppErrorEntry, AppErrorsService } from './app-errors.service';

const PAGE_SIZE = 50;

/**
 * `/superadmin/errors` (the superadmin, Cris 2026-12-11): the errors signed-in people ran into,
 * newest first, from the page or from a failed server call. Loads only when opened or on
 * "Actualizar" (no automatic refresh). Entries can be deleted once read.
 */
@Component({
  selector: 'app-app-errors',
  imports: [ConfirmDialog, LocalDatePipe, Pager, RouterLink],
  templateUrl: './app-errors.html',
  styleUrls: [
    '../../admin/admin.scss',
    '../../../shared/pager/_list-filters.scss',
    './app-errors.scss',
  ],
})
export class AppErrors {
  private readonly service = inject(AppErrorsService);
  private readonly directory = inject(EvaluationService);
  protected readonly i18n = inject(I18n);
  private readonly confirm = viewChild.required(ConfirmDialog);

  protected readonly sources: AppErrorSource[] = ['app', 'server', 'csp', 'signin'];
  protected readonly source = signal<AppErrorSource | ''>('');
  protected readonly failed = signal(false);
  protected readonly busy = signal(false);
  protected readonly message = signal<{ kind: 'ok' | 'error'; text: string } | null>(null);
  protected readonly people = signal<StudentOption[]>([]);
  private readonly names = computed(
    () => new Map(this.people().map((p) => [p.uid, `${p.name} · ${p.email}`])),
  );
  protected readonly pages = new CursorPages<AppErrorEntry, AppErrorCursor>((after) =>
    this.service.page(this.source(), PAGE_SIZE, after),
  );
  protected readonly cloudLogs = cloudLogsUrl(environment.firebase.projectId ?? 'indab-academy');

  constructor() {
    void this.directory
      .assignable()
      .then((people) => this.people.set(people))
      .catch(() => undefined);
    void this.show(this.pages.first());
  }

  protected nameOf(uid: string): string {
    if (!uid) return this.i18n.messages().appErrors.visitor;
    return this.names().get(uid) ?? uid;
  }

  protected pickSource(source: string): void {
    this.source.set(
      this.sources.includes(source as AppErrorSource) ? (source as AppErrorSource) : '',
    );
    void this.show(this.pages.first());
  }

  protected refresh(): void {
    this.message.set(null);
    void this.show(this.pages.first());
  }

  protected next(): void {
    void this.show(this.pages.next());
  }

  protected previous(): void {
    void this.show(this.pages.previous());
  }

  protected async remove(entry: AppErrorEntry): Promise<void> {
    const t = this.i18n.messages().appErrors;
    this.busy.set(true);
    try {
      await this.service.remove(entry.id);
      this.message.set({ kind: 'ok', text: t.deleted(1) });
      await this.show(this.pages.first());
    } catch {
      this.message.set({ kind: 'error', text: t.deleteFailed });
    } finally {
      this.busy.set(false);
    }
  }

  protected async removePage(): Promise<void> {
    const t = this.i18n.messages().appErrors;
    const ids = this.pages.items().map((e) => e.id);
    if (!ids.length) return;
    const ok = await this.confirm().ask({
      title: t.confirmTitle,
      message: t.confirmText(ids.length),
      confirm: t.delete,
      tone: 'danger',
      icon: 'trash',
    });
    if (!ok) return;
    this.busy.set(true);
    try {
      await this.service.removeAll(ids);
      this.message.set({ kind: 'ok', text: t.deleted(ids.length) });
      await this.show(this.pages.first());
    } catch {
      this.message.set({ kind: 'error', text: t.deleteFailed });
    } finally {
      this.busy.set(false);
    }
  }

  private async show(load: Promise<void>): Promise<void> {
    try {
      await load;
      this.failed.set(false);
    } catch {
      this.failed.set(true);
    }
  }
}
