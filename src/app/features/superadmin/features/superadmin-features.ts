import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { FeaturePerson } from '../../../core/features/feature-flags-data';
import { FeatureFlags } from '../../../core/features/feature-flags.service';
import { I18n } from '../../../core/i18n/i18n.service';
import {
  FEATURE_KEYS,
  FEATURE_MODES,
  FeatureKey,
  FeatureMode,
  MAX_TESTERS,
} from '../../../core/models/feature-flags';
import { modeOf } from '../../../core/models/feature-flags';

/** How many matches the tester search lists at once. */
const SEARCH_RESULTS = 8;

/**
 * `/superadmin/features` (the superadmin, Cris 2026-12-11): who sees each part of the app while it
 * is in development (feature flags), plus specific people who test it whatever its mode (Cris
 * 2026-12-12). A change is saved at once and reaches every open browser through `FeatureFlags`'
 * listener.
 */
@Component({
  selector: 'app-superadmin-features',
  imports: [RouterLink],
  templateUrl: './superadmin-features.html',
  styleUrls: ['../../admin/admin.scss', './superadmin-features.scss'],
})
export class SuperadminFeatures {
  protected readonly flags = inject(FeatureFlags);
  protected readonly i18n = inject(I18n);

  protected readonly keys = FEATURE_KEYS;
  protected readonly modes = FEATURE_MODES;
  protected readonly maxTesters = MAX_TESTERS;
  protected readonly loading = signal(true);
  protected readonly busy = signal<FeatureKey | null>(null);
  protected readonly message = signal<{ kind: 'ok' | 'error'; text: string } | null>(null);

  /** The feature whose tester search is open. */
  protected readonly picking = signal<FeatureKey | null>(null);
  protected readonly search = signal('');
  /** Every account, loaded the first time a search opens (or to name the testers). */
  protected readonly people = signal<FeaturePerson[] | null>(null);
  protected readonly peopleFailed = signal(false);
  private peopleLoad: Promise<void> | null = null;

  private readonly byUid = computed(() => new Map((this.people() ?? []).map((p) => [p.uid, p])));

  /** Matches for the open search, leaving out who already tests it. */
  protected readonly matches = computed(() => {
    const key = this.picking();
    const people = this.people();
    if (!key || !people) {
      return [];
    }
    const taken = new Set(this.testersOf(key));
    const term = this.search().trim().toLowerCase();
    return (
      people
        // The superadmin sees every feature anyway.
        .filter((p) => !taken.has(p.uid) && p.role !== 'superadmin')
        .filter((p) => !term || `${p.name} ${p.email}`.toLowerCase().includes(term))
        .slice(0, SEARCH_RESULTS)
    );
  });

  constructor() {
    void this.flags.whenReady().finally(() => {
      this.loading.set(false);
      // Name the testers already picked.
      if (Object.values(this.flags.testers()).some((list) => list?.length)) {
        void this.loadPeople();
      }
    });
  }

  protected modeOf(key: FeatureKey): FeatureMode {
    return modeOf(this.flags.flags(), key);
  }

  protected testersOf(key: FeatureKey): string[] {
    return this.flags.testers()[key] ?? [];
  }

  /** A tester's name and email; uids not (yet) found show as such. */
  protected person(uid: string): { name: string; email: string } {
    const found = this.byUid().get(uid);
    if (found) {
      return found;
    }
    return {
      name: this.people() ? this.i18n.messages().featureFlags.unknownPerson : '…',
      email: '',
    };
  }

  protected roleLabel(role: string): string {
    const roles = this.i18n.messages().admin.roles as Record<string, string>;
    return roles[role] ?? roles['student'];
  }

  protected async choose(key: FeatureKey, mode: FeatureMode): Promise<void> {
    if (this.modeOf(key) === mode || this.busy()) {
      return;
    }
    const t = this.i18n.messages().featureFlags;
    this.busy.set(key);
    this.message.set(null);
    try {
      await this.flags.setMode(key, mode);
      this.message.set({ kind: 'ok', text: t.saved(t.items[key].title, t.modes[mode]) });
    } catch {
      this.message.set({ kind: 'error', text: t.saveFailed });
    } finally {
      this.busy.set(null);
    }
  }

  protected openSearch(key: FeatureKey): void {
    this.picking.set(key);
    this.search.set('');
    void this.loadPeople();
  }

  protected closeSearch(): void {
    this.picking.set(null);
    this.search.set('');
  }

  protected async addTester(key: FeatureKey, person: FeaturePerson): Promise<void> {
    const current = this.testersOf(key);
    if (current.includes(person.uid) || current.length >= MAX_TESTERS) {
      return;
    }
    const t = this.i18n.messages().featureFlags;
    if (await this.saveTesters(key, [...current, person.uid])) {
      this.message.set({ kind: 'ok', text: t.testerAdded(person.name, t.items[key].title) });
      this.search.set('');
    }
  }

  protected async removeTester(key: FeatureKey, uid: string): Promise<void> {
    const t = this.i18n.messages().featureFlags;
    const name = this.person(uid).name;
    if (
      await this.saveTesters(
        key,
        this.testersOf(key).filter((id) => id !== uid),
      )
    ) {
      this.message.set({ kind: 'ok', text: t.testerRemoved(name, t.items[key].title) });
    }
  }

  private async saveTesters(key: FeatureKey, uids: string[]): Promise<boolean> {
    if (this.busy()) {
      return false;
    }
    this.busy.set(key);
    this.message.set(null);
    try {
      await this.flags.setTesters(key, uids);
      return true;
    } catch {
      this.message.set({ kind: 'error', text: this.i18n.messages().featureFlags.saveFailed });
      return false;
    } finally {
      this.busy.set(null);
    }
  }

  private loadPeople(): Promise<void> {
    if (!this.peopleLoad) {
      this.peopleFailed.set(false);
      this.peopleLoad = this.flags.people().then(
        (people) => this.people.set(people),
        () => {
          this.peopleFailed.set(true);
          this.peopleLoad = null;
        },
      );
    }
    return this.peopleLoad;
  }
}
