import { Timestamp, getFirestore } from 'firebase-admin/firestore';
import { Agency } from './figures.js';
import { NewsStore, PendingNews } from './fill.js';

/** `marketNews` in Firestore, written with the Admin SDK (rules let only staff write). */
export class AdminNewsStore implements NewsStore {
  private readonly db = getFirestore();

  async pending(from: number, to: number): Promise<PendingNews[]> {
    const snap = await this.db
      .collection('marketNews')
      .where('time', '>=', from)
      .where('time', '<=', to)
      .get();
    return snap.docs
      .filter((d) => d.id.startsWith('official-'))
      .map((d) => ({
        id: d.id,
        time: d.get('time') as number,
        actual: (d.get('actual') as string | null | undefined) ?? null,
        previous: (d.get('previous') as string | null | undefined) ?? null,
      }))
      .filter((n) => n.actual === null);
  }

  async write(
    id: string,
    figures: { actual: string; previous?: string },
    source: Agency,
  ): Promise<void> {
    // updatedBy names the agency, so staff and the app can tell the figure was filled in.
    await this.db
      .doc(`marketNews/${id}`)
      .update({ ...figures, updatedBy: `auto:${source}`, updatedAt: Timestamp.now() });
  }
}
