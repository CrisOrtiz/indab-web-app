import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { I18n } from '../../../core/i18n/i18n.service';
import { LocalDatePipe } from '../../../core/i18n/local-date.pipe';
import { MAX_MENTORSHIPS_PER_STUDENT, Mentorship } from '../../../core/models/mentorship';
import { UserRole, isAdminRole } from '../../../core/models/user-profile';
import { Icon } from '../../../shared/icon/icon';
import { MentorshipService } from '../../mentorships/mentorship.service';
import { AdminService } from '../admin.service';
import { AdminUserFilter, AdminUserRow, filterUsers, hasAcademyAccess } from '../admin-users';

// User management at /admin/users. Admins change roles, academy access, the funded accounts
// tool and mentorships of everyone; trainers (mentors) see only students, grant them academy access and set their
// mentorships, but never change a role or take access away (the rules enforce the writes).
@Component({
  selector: 'app-admin-users',
  imports: [Icon, LocalDatePipe, RouterLink],
  providers: [AdminService],
  templateUrl: './users.html',
  styleUrls: ['../admin.scss', './users.scss'],
})
export class AdminUsers {
  protected readonly admin = inject(AdminService);
  protected readonly auth = inject(AuthService);
  protected readonly i18n = inject(I18n);

  protected readonly filter = signal<AdminUserFilter>({
    search: '',
    role: 'all',
    access: 'all',
    mentorship: '',
  });
  protected readonly mentorships = signal<Mentorship[]>([]);
  protected readonly mentorshipNames = computed(
    () => new Map(this.mentorships().map((m) => [m.id, m.name])),
  );
  protected readonly activeMentorships = computed(() => this.mentorships().filter((m) => m.active));
  protected readonly maxMentorships = MAX_MENTORSHIPS_PER_STUDENT;
  /** Admins see everyone; trainers see only students. */
  protected readonly rows = computed(() =>
    this.auth.isAdmin()
      ? this.admin.users()
      : this.admin.users().filter((row) => row.profile.role === 'student'),
  );
  protected readonly visible = computed(() => filterUsers(this.rows(), this.filter()));
  protected readonly stats = computed(() => {
    const users = this.rows();
    return {
      total: users.length,
      granted: users.filter(hasAcademyAccess).length,
      admins: users.filter((row) => isAdminRole(row.profile.role)).length,
      trainers: users.filter((row) => row.profile.role === 'trainer').length,
    };
  });

  /** uids with a write in flight, to disable their controls. */
  protected readonly saving = signal<ReadonlySet<string>>(new Set());
  protected readonly message = signal<{ kind: 'ok' | 'error'; text: string } | null>(null);

  protected readonly hasAcademyAccess = hasAcademyAccess;
  protected readonly isAdminRole = isAdminRole;

  constructor() {
    // Mentorships are only for the column and filter; the users list works without them.
    inject(MentorshipService)
      .all()
      .then((list) => this.mentorships.set(list))
      .catch(() => undefined);
  }

  /** Active mentorships the student is not in yet. */
  protected joinable(row: AdminUserRow): Mentorship[] {
    const mine = row.profile.mentorshipIds ?? [];
    return this.activeMentorships().filter((m) => !mine.includes(m.id));
  }

  protected isSelf(row: AdminUserRow): boolean {
    return row.profile.uid === this.auth.user()?.uid;
  }

  /** Admins switch access both ways; trainers only open it to a pending student. */
  protected canToggleAccess(row: AdminUserRow): boolean {
    return this.auth.isAdmin() || (row.profile.role === 'student' && !this.hasAcademyAccess(row));
  }

  protected label(row: AdminUserRow): string {
    return row.profile.displayName || row.profile.email || row.profile.uid;
  }

  protected updateFilter(patch: Partial<AdminUserFilter>): void {
    this.filter.update((current) => ({ ...current, ...patch }));
  }

  protected async changeRole(row: AdminUserRow, select: HTMLSelectElement): Promise<void> {
    const role = select.value as UserRole;
    const t = this.i18n.messages().admin;
    if (role === 'admin' && !confirm(t.confirmAdmin(this.label(row)))) {
      select.value = row.profile.role;
      return;
    }
    const ok = await this.save(
      row,
      () => this.admin.setRole(row.profile.uid, role),
      t.roleChanged(this.label(row), t.roles[role]),
    );
    if (!ok) {
      select.value = row.profile.role;
    }
  }

  protected async toggleAccess(row: AdminUserRow, input: HTMLInputElement): Promise<void> {
    const academy = input.checked;
    const t = this.i18n.messages().admin;
    const text = academy ? t.accessGranted(this.label(row)) : t.accessRemoved(this.label(row));
    const ok = await this.save(
      row,
      () => this.admin.setAcademyAccess(row.profile.uid, academy),
      text,
    );
    if (!ok) {
      input.checked = !academy;
    }
  }

  /** Admins turn the funded accounts tool on or off per user (admins always have it). */
  protected async toggleFunding(row: AdminUserRow, input: HTMLInputElement): Promise<void> {
    const funding = input.checked;
    const t = this.i18n.messages().admin;
    const text = funding ? t.fundingGranted(this.label(row)) : t.fundingRemoved(this.label(row));
    const ok = await this.save(row, () => this.admin.setFunding(row.profile.uid, funding), text);
    if (!ok) {
      input.checked = !funding;
    }
  }

  /** Admins turn the trading tool on or off per user (admins always have it). */
  protected async toggleTrading(row: AdminUserRow, input: HTMLInputElement): Promise<void> {
    const trading = input.checked;
    const t = this.i18n.messages().admin;
    const text = trading ? t.tradingGranted(this.label(row)) : t.tradingRemoved(this.label(row));
    const ok = await this.save(row, () => this.admin.setTrading(row.profile.uid, trading), text);
    if (!ok) {
      input.checked = !trading;
    }
  }

  protected async addMentorship(row: AdminUserRow, select: HTMLSelectElement): Promise<void> {
    const id = select.value;
    select.value = '';
    const current = row.profile.mentorshipIds ?? [];
    if (!id || current.includes(id)) {
      return;
    }
    const t = this.i18n.messages().mentorships;
    await this.save(
      row,
      () => this.admin.setMentorships(row.profile.uid, [...current, id]),
      t.added(this.label(row), this.mentorshipNames().get(id) ?? ''),
    );
  }

  protected async removeMentorship(row: AdminUserRow, id: string): Promise<void> {
    const t = this.i18n.messages().mentorships;
    await this.save(
      row,
      () =>
        this.admin.setMentorships(
          row.profile.uid,
          (row.profile.mentorshipIds ?? []).filter((m) => m !== id),
        ),
      t.removed(this.label(row), this.mentorshipNames().get(id) ?? t.deleted),
    );
  }

  private async save(
    row: AdminUserRow,
    write: () => Promise<void>,
    success: string,
  ): Promise<boolean> {
    const uid = row.profile.uid;
    this.saving.update((set) => new Set(set).add(uid));
    try {
      await write();
      this.message.set({ kind: 'ok', text: success });
      return true;
    } catch {
      this.message.set({
        kind: 'error',
        text: this.i18n.messages().admin.saveFailed(this.label(row)),
      });
      return false;
    } finally {
      this.saving.update((set) => {
        const next = new Set(set);
        next.delete(uid);
        return next;
      });
    }
  }
}
