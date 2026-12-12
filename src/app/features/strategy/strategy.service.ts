import { Injectable, inject } from '@angular/core';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { AuthService } from '../../core/auth/auth.service';
import { CLOUD_FUNCTIONS, FIRESTORE } from '../../core/firebase/firebase.providers';
import {
  OFFICIAL_SLOTS,
  SOURCE_TEXT_MAX,
  SOURCE_TITLE_MAX,
  STRATEGY_SLOTS,
  type StrategyRule,
  type StrategySource,
  type StrategySourceKind,
} from '../../core/models/strategy';

/** A source to add: its title, kind and text (a PDF's, read in the browser). */
export interface NewSource {
  title: string;
  kind: StrategySourceKind;
  text: string;
  pages: number;
}

/**
 * "Mi estrategia": the user's own strategy sources and INDAB's official ones, and whether the
 * chart AI uses INDAB's. `official` picks INDAB's list (admins write it).
 */
@Injectable({ providedIn: 'root' })
export class StrategyService {
  private readonly firestore = inject(FIRESTORE);
  private readonly auth = inject(AuthService);
  private readonly functions = inject(CLOUD_FUNCTIONS);

  private uid(): string {
    const uid = this.auth.user()?.uid;
    if (!uid) throw new Error('Not signed in');
    return uid;
  }

  private path(official: boolean): string[] {
    return official ? ['strategySources'] : ['users', this.uid(), 'strategySources'];
  }

  /** The sources of one list, by slot. */
  async list(official = false): Promise<StrategySource[]> {
    const [first, ...rest] = this.path(official);
    const snap = await getDocs(collection(this.firestore, first, ...rest));
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          title: String(data['title'] ?? ''),
          kind: (data['kind'] as StrategySourceKind) ?? 'text',
          text: String(data['text'] ?? ''),
          pages: Number(data['pages'] ?? 0),
          enabled: data['enabled'] !== false,
          status: data['status'] ?? 'pending',
          summary: String(data['summary'] ?? ''),
          rules: Array.isArray(data['rules']) ? (data['rules'] as StrategyRule[]) : [],
        } satisfies StrategySource;
      })
      .sort((a, b) => a.id.localeCompare(b.id));
  }

  /** Adds a source in the first free slot and asks the AI for its summary and rules. */
  async add(source: NewSource, taken: readonly string[], official = false): Promise<string> {
    const slots = official ? OFFICIAL_SLOTS : STRATEGY_SLOTS;
    const id = slots.find((s) => !taken.includes(s));
    if (!id) throw new Error('No free slot');
    const [first, ...rest] = this.path(official);
    await setDoc(doc(this.firestore, first, ...rest, id), {
      title: source.title.trim().slice(0, SOURCE_TITLE_MAX),
      kind: source.kind,
      text: source.text.slice(0, SOURCE_TEXT_MAX),
      pages: source.pages,
      enabled: true,
      status: 'pending',
      summary: '',
      rules: [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  }

  /** Asks the AI for a source's summary and rules (written by the server). */
  digest(id: string, lang: string, official = false): Promise<unknown> {
    return this.functions.call('strategyDigest', { id, official, lang });
  }

  async update(
    id: string,
    changes: Partial<Pick<StrategySource, 'title' | 'enabled' | 'rules'>>,
    official = false,
  ): Promise<void> {
    const [first, ...rest] = this.path(official);
    await updateDoc(doc(this.firestore, first, ...rest, id), {
      ...changes,
      updatedAt: serverTimestamp(),
    });
  }

  async remove(id: string, official = false): Promise<void> {
    const [first, ...rest] = this.path(official);
    await deleteDoc(doc(this.firestore, first, ...rest, id));
  }

  /** Whether the AI also reads INDAB's sources (on unless the user turned it off). */
  async useOfficial(): Promise<boolean> {
    const snap = await getDoc(doc(this.firestore, 'users', this.uid(), 'settings', 'strategy'));
    return snap.get('useOfficial') !== false;
  }

  async setUseOfficial(on: boolean): Promise<void> {
    await setDoc(doc(this.firestore, 'users', this.uid(), 'settings', 'strategy'), {
      useOfficial: on,
      updatedAt: serverTimestamp(),
    });
  }
}
