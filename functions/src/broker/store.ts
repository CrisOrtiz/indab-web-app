import { FieldValue, getFirestore } from 'firebase-admin/firestore';

/** A field path update (dotted keys) where `DELETE` removes the field. */
export const DELETE = Symbol('delete');
export type Update = Record<string, unknown>;

/** The few Firestore operations the broker code uses, so tests can run on a plain map. */
export interface Store {
  get<T = Record<string, unknown>>(path: string): Promise<T | null>;
  set(path: string, data: Record<string, unknown>): Promise<void>;
  update(path: string, data: Update): Promise<void>;
  delete(path: string): Promise<void>;
  /** Ids of the documents in a top-level collection. */
  ids(collection: string): Promise<string[]>;
}

export class AdminStore implements Store {
  private readonly db = getFirestore();

  async get<T>(path: string): Promise<T | null> {
    const snap = await this.db.doc(path).get();
    return snap.exists ? (snap.data() as T) : null;
  }

  async set(path: string, data: Record<string, unknown>): Promise<void> {
    await this.db.doc(path).set(data);
  }

  async update(path: string, data: Update): Promise<void> {
    const mapped: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(data)) mapped[k] = v === DELETE ? FieldValue.delete() : v;
    await this.db.doc(path).update(mapped);
  }

  async delete(path: string): Promise<void> {
    await this.db.doc(path).delete();
  }

  async ids(collection: string): Promise<string[]> {
    const refs = await this.db.collection(collection).listDocuments();
    return refs.map((r) => r.id);
  }
}

/** In-memory store for tests: documents keyed by path, dotted updates like Firestore. */
export class MemoryStore implements Store {
  readonly docs = new Map<string, Record<string, unknown>>();

  async get<T>(path: string): Promise<T | null> {
    const doc = this.docs.get(path);
    return doc ? (structuredClone(doc) as T) : null;
  }

  async set(path: string, data: Record<string, unknown>): Promise<void> {
    this.docs.set(path, structuredClone(data));
  }

  async update(path: string, data: Update): Promise<void> {
    const doc = this.docs.get(path);
    if (!doc) throw new Error(`No document at ${path}`);
    for (const [key, value] of Object.entries(data)) {
      const parts = key.split('.');
      let target = doc as Record<string, unknown>;
      for (const part of parts.slice(0, -1)) {
        target = (target[part] ??= {}) as Record<string, unknown>;
      }
      const last = parts[parts.length - 1];
      if (value === DELETE) delete target[last];
      else target[last] = structuredClone(value);
    }
  }

  async delete(path: string): Promise<void> {
    this.docs.delete(path);
  }

  async ids(collection: string): Promise<string[]> {
    return [...this.docs.keys()]
      .filter((p) => p.startsWith(`${collection}/`) && p.split('/').length === 2)
      .map((p) => p.split('/')[1]);
  }
}
