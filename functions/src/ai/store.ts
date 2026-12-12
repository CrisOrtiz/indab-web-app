import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import type { RangeNews } from './prompt.js';
import type { AiQuestion, AiStore, SourceToDigest } from './service.js';
import { SOURCE_TEXT_MAX, type Digest, type PromptSource } from './strategy.js';

/** Most releases sent with one question. */
const NEWS_LIMIT = 25;

export class AdminAiStore implements AiStore {
  private readonly db = getFirestore();

  async role(uid: string): Promise<string | undefined> {
    return (await this.db.doc(`users/${uid}`).get()).get('role') as string | undefined;
  }

  async tradingEnabled(uid: string): Promise<boolean> {
    return (await this.db.doc(`enrollments/${uid}`).get()).get('trading') === true;
  }

  async tradingUsers(): Promise<number> {
    const snap = await this.db.collection('enrollments').where('trading', '==', true).count().get();
    return snap.data().count;
  }

  async news(from: number, to: number): Promise<RangeNews[]> {
    const snap = await this.db
      .collection('marketNews')
      .where('time', '>=', from)
      .where('time', '<=', to)
      .orderBy('time')
      .limit(NEWS_LIMIT)
      .get();
    return snap.docs.map((d) => {
      const n = d.data();
      return {
        time: n['time'] as number,
        name: String(n['name'] ?? ''),
        country: String(n['country'] ?? ''),
        impact: String(n['impact'] ?? ''),
        actual: (n['actual'] as string | null) ?? null,
        forecast: (n['forecast'] as string | null) ?? null,
        previous: (n['previous'] as string | null) ?? null,
      };
    });
  }

  reserve(uid: string, day: string, limit: number): Promise<number | null> {
    const ref = this.db.doc(`aiUsage/${uid}`);
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const count = snap.get('day') === day ? ((snap.get('count') as number) ?? 0) : 0;
      if (count >= limit) return null;
      tx.set(ref, { day, count: count + 1, updatedAt: FieldValue.serverTimestamp() });
      return count + 1;
    });
  }

  async refund(uid: string, day: string): Promise<void> {
    const ref = this.db.doc(`aiUsage/${uid}`);
    await this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (snap.get('day') !== day) return;
      tx.update(ref, { count: Math.max(0, ((snap.get('count') as number) ?? 1) - 1) });
    });
  }

  async save(uid: string, question: AiQuestion, keep: number): Promise<string> {
    const list = this.db.collection(`users/${uid}/aiQuestions`);
    const ref = await list.add({ ...question, createdAt: FieldValue.serverTimestamp() });
    // A count costs one read per 1000 entries; the oldest are read only when over the limit.
    const total = (await list.count().get()).data().count;
    if (total > keep) {
      const old = await list
        .orderBy('createdAt')
        .limit(total - keep)
        .get();
      const batch = this.db.batch();
      old.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
    return ref.id;
  }

  async sources(uid: string): Promise<PromptSource[]> {
    const [own, settings] = await Promise.all([
      this.db
        .collection(`users/${uid}/strategySources`)
        .where('enabled', '==', true)
        .limit(5)
        .get(),
      this.db.doc(`users/${uid}/settings/strategy`).get(),
    ]);
    const official =
      settings.get('useOfficial') === false
        ? []
        : (await this.db.collection('strategySources').where('enabled', '==', true).limit(5).get())
            .docs;
    const toSource = (
      d: FirebaseFirestore.QueryDocumentSnapshot,
      ref: string,
      isOfficial: boolean,
    ) => {
      const s = d.data();
      const rules = Array.isArray(s['rules']) ? (s['rules'] as unknown[]) : [];
      return {
        ref,
        title: String(s['title'] ?? '').slice(0, 120),
        kind: String(s['kind'] ?? 'text'),
        official: isOfficial,
        summary: String(s['summary'] ?? '').slice(0, 1500),
        rules: rules.slice(0, 30).map((r) => {
          const rule = (r ?? {}) as Record<string, unknown>;
          return {
            text: String(rule['text'] ?? '').slice(0, 300),
            page: typeof rule['page'] === 'number' ? rule['page'] : null,
          };
        }),
        text: String(s['text'] ?? '').slice(0, SOURCE_TEXT_MAX),
      };
    };
    const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id);
    return [
      ...[...own.docs].sort(byId).map((d, i) => toSource(d, String(i + 1), false)),
      ...[...official].sort(byId).map((d, i) => toSource(d, `I${i + 1}`, true)),
    ];
  }

  private sourceRef(owner: string | null, id: string) {
    return this.db.doc(owner ? `users/${owner}/strategySources/${id}` : `strategySources/${id}`);
  }

  async source(owner: string | null, id: string): Promise<SourceToDigest | null> {
    const snap = await this.sourceRef(owner, id).get();
    if (!snap.exists) return null;
    return { title: String(snap.get('title') ?? ''), text: String(snap.get('text') ?? '') };
  }

  async saveDigest(owner: string | null, id: string, digest: Digest | null): Promise<void> {
    await this.sourceRef(owner, id).update(
      digest
        ? { ...digest, status: 'ready', updatedAt: FieldValue.serverTimestamp() }
        : { status: 'failed', updatedAt: FieldValue.serverTimestamp() },
    );
  }
}
