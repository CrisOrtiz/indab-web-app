import { Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { FeatureFlags } from '../../core/features/feature-flags.service';
import { I18n, LANGUAGES, Language } from '../../core/i18n/i18n.service';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';
import { TimeZoneService } from '../../core/time-zone/time-zone.service';
import { PracticeSession } from '../../core/models/practice';
import { DeviceSession } from '../../core/models/user-profile';
import { Avatar } from '../../shared/avatar/avatar';
import { PhotoError } from '../../shared/avatar/resize-image';
import {
  MIN_BIRTH_DATE,
  detailsForm,
  detailsValue,
  today,
} from '../../shared/personal-details/personal-details';
import { authErrorMessage } from '../auth/auth-errors';
import { newPasswordValidators } from '../auth/password-rules';
import { NotificationSettingsPanel } from '../notifications/notification-settings';
import { PushSettingsPanel } from '../notifications/push-settings';
import { ReviewPanel } from '../reviews/review-panel';
import { signedMoney } from '../practice/practice-format';
import { PracticeService } from '../practice/practice.service';
import { shownStatus } from '../practice/resume';
import { summarizePractice } from './practice-summary';
import { ProfileService, signInMethods } from './profile.service';
import { SessionsService, openSessions } from './sessions.service';

/** How many of the latest practice sessions the summary covers. */
export const PRACTICE_SESSIONS = 50;

/** How many sessions the "latest" list shows. */
const RECENT_SESSIONS = 5;

type Section = 'photo' | 'name' | 'password' | 'sessions';
type Status = { kind: 'error' | 'notice'; text: string };

/**
 * `/profile`: the signed-in user's photo, name and details, password, open sessions, language,
 * practice results and (with academy access) their review of INDAB; trainers and admins also choose what they get notified of.
 */
@Component({
  selector: 'app-profile',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    Avatar,
    LocalDatePipe,
    NotificationSettingsPanel,
    PushSettingsPanel,
    ReviewPanel,
  ],
  templateUrl: './profile.html',
  styleUrl: './profile.scss',
})
export class Profile {
  /** Attempts left open past their time show as finished. */
  protected readonly statusOf = (session: PracticeSession) => shownStatus(session, Date.now());

  protected readonly auth = inject(AuthService);
  protected readonly i18n = inject(I18n);
  protected readonly flags = inject(FeatureFlags);
  protected readonly zones = inject(TimeZoneService);
  private readonly profiles = inject(ProfileService);
  private readonly practice = inject(PracticeService);
  private readonly devices = inject(SessionsService);
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly destroyRef = inject(DestroyRef);
  private destroyed = false;

  protected readonly languages = LANGUAGES;
  protected readonly signed = signedMoney;

  protected readonly name = computed(
    () =>
      this.auth.profile()?.displayName ||
      this.auth.user()?.displayName ||
      this.auth.user()?.email ||
      '',
  );
  protected readonly email = computed(() => this.auth.user()?.email ?? '');
  /** The uploaded photo wins over the Google one. */
  protected readonly photo = computed(
    () => this.auth.profile()?.photoURL || this.auth.user()?.photoURL || null,
  );
  protected readonly hasUploadedPhoto = computed(() => !!this.auth.profile()?.photoURL);
  protected readonly hasGooglePhoto = computed(() => !!this.auth.user()?.photoURL);
  protected readonly methods = computed(() => signInMethods(this.auth.user()));
  protected readonly hasPassword = computed(() => this.methods().includes('password'));
  protected readonly memberSince = computed(() => {
    const created = this.auth.profile()?.createdAt;
    const fallback = this.auth.user()?.metadata?.creationTime;
    return created?.toDate?.() ?? (fallback ? new Date(fallback) : null);
  });
  protected readonly access = computed(() =>
    this.auth.isAdmin() ? 'admin' : this.auth.hasAcademyAccess() ? 'enabled' : 'pending',
  );

  protected readonly busy = signal<Section | null>(null);
  protected readonly status = signal<Partial<Record<Section, Status>>>({});

  protected readonly nameForm = this.fb.group({
    displayName: ['', [Validators.required, Validators.maxLength(80)]],
    details: detailsForm(),
  });
  protected readonly details = this.nameForm.controls.details;
  protected readonly minBirthDate = MIN_BIRTH_DATE;
  protected readonly maxBirthDate = today();
  protected readonly passwordForm = this.fb.group({
    current: [''],
    password: ['', newPasswordValidators],
    confirm: [''],
  });

  /** Latest practice sessions; null while loading. */
  protected readonly sessions = signal<PracticeSession[] | null>(null);
  protected readonly practiceFailed = signal(false);
  protected readonly summary = computed(() => summarizePractice(this.sessions() ?? []));
  protected readonly recent = computed(() => (this.sessions() ?? []).slice(0, RECENT_SESSIONS));
  protected readonly maxSessions = PRACTICE_SESSIONS;

  /** Browsers the account is signed in on, this one first; null while loading. */
  private readonly deviceSessions = signal<DeviceSession[] | null>(null);
  protected readonly sessionsFailed = signal(false);
  protected readonly openSessions = computed(() => {
    const all = this.deviceSessions();
    if (!all) {
      return null;
    }
    const current = this.auth.sessionId();
    return openSessions(all).sort((a, b) => Number(b.id === current) - Number(a.id === current));
  });
  protected readonly otherSessions = computed(() =>
    (this.openSessions() ?? []).filter((s) => s.id !== this.auth.sessionId()),
  );

  constructor() {
    // Fill the form once the profile loads, without overwriting what the user is typing.
    effect(() => {
      const profile = this.auth.profile();
      const name = profile?.displayName ?? this.auth.user()?.displayName ?? '';
      untracked(() => {
        if (!this.nameForm.dirty) {
          this.nameForm.setValue({
            displayName: name,
            details: { birthDate: profile?.birthDate ?? '', whatsapp: profile?.whatsapp ?? '' },
          });
        }
      });
    });
    this.destroyRef.onDestroy(() => (this.destroyed = true));
    this.loadPractice();
    this.watchSessions();
  }

  protected async changePhoto(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    input.value = '';
    if (!file) {
      return;
    }
    await this.run('photo', this.i18n.messages().profile.photoSaved, () =>
      this.profiles.uploadPhoto(file),
    );
  }

  protected removePhoto(): Promise<void> {
    return this.run('photo', this.i18n.messages().profile.photoRemoved, () =>
      this.profiles.removePhoto(),
    );
  }

  protected async saveName(): Promise<void> {
    const control = this.nameForm.controls.displayName;
    control.setValue(control.value.trim());
    if (this.nameForm.invalid) {
      this.nameForm.markAllAsTouched();
      return;
    }
    await this.run('name', this.i18n.messages().profile.detailsSaved, async () => {
      await this.profiles.updatePersonal(control.value, detailsValue(this.details));
      this.nameForm.markAsPristine();
    });
  }

  protected signOutSession(id: string): Promise<void> {
    const uid = this.auth.user()!.uid;
    return this.run('sessions', this.i18n.messages().profile.sessionSignedOut, () =>
      this.devices.signOut(uid, id),
    );
  }

  protected signOutOthers(): Promise<void> {
    const uid = this.auth.user()!.uid;
    const ids = this.otherSessions().map((s) => s.id);
    return this.run('sessions', this.i18n.messages().profile.othersSignedOut, () =>
      this.devices.signOutAll(uid, ids),
    );
  }

  protected async savePassword(): Promise<void> {
    const t = this.i18n.messages().profile;
    const { current, password, confirm } = this.passwordForm.getRawValue();
    this.passwordForm.markAllAsTouched();
    if (this.hasPassword() && !current) {
      return this.setStatus('password', { kind: 'error', text: t.currentRequired });
    }
    if (this.passwordForm.invalid) {
      return this.setStatus('password', null);
    }
    if (password !== confirm) {
      return this.setStatus('password', { kind: 'error', text: t.passwordMismatch });
    }
    const changing = this.hasPassword();
    await this.run('password', changing ? t.passwordChanged : t.passwordSet, async () => {
      if (changing) {
        await this.profiles.changePassword(current, password);
      } else {
        await this.profiles.setPassword(password);
      }
      this.passwordForm.reset();
    });
  }

  protected async sendReset(): Promise<void> {
    const email = this.email();
    await this.run('password', this.i18n.messages().profile.resetSent(email), () =>
      this.auth.sendPasswordReset(email),
    );
  }

  protected useLanguage(language: string): void {
    this.i18n.use(language as Language);
  }

  private async loadPractice(): Promise<void> {
    await this.auth.whenReady();
    const uid = this.auth.user()?.uid;
    if (!uid) {
      return;
    }
    try {
      this.sessions.set(await this.practice.mySessions(uid, PRACTICE_SESSIONS));
    } catch {
      this.practiceFailed.set(true);
      this.sessions.set([]);
    }
  }

  private async watchSessions(): Promise<void> {
    await this.auth.whenReady();
    const uid = this.auth.user()?.uid;
    if (!uid || this.destroyed) {
      return;
    }
    let pruned = false;
    const stop = this.devices.watch(
      uid,
      (sessions) => {
        this.deviceSessions.set(sessions);
        if (!pruned) {
          pruned = true;
          this.devices.prune(uid, sessions).catch(() => undefined);
        }
      },
      () => {
        this.sessionsFailed.set(true);
        this.deviceSessions.set([]);
      },
    );
    this.destroyRef.onDestroy(stop);
  }

  private async run(section: Section, done: string, action: () => Promise<void>): Promise<void> {
    this.busy.set(section);
    // One message at a time: a new action clears the last one, whatever section it was in.
    this.status.set({});
    try {
      await action();
      this.setStatus(section, { kind: 'notice', text: done });
    } catch (e) {
      this.setStatus(section, { kind: 'error', text: this.errorText(e) });
    } finally {
      this.busy.set(null);
    }
  }

  private errorText(error: unknown): string {
    const messages = this.i18n.messages();
    if (error instanceof PhotoError) {
      return messages.profile.photoErrors[error.reason];
    }
    return authErrorMessage(error, messages.auth.errors);
  }

  private setStatus(section: Section, status: Status | null): void {
    this.status.update((all) => ({ ...all, [section]: status ?? undefined }));
  }
}
