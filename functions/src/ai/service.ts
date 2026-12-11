import { HttpsError } from 'firebase-functions/v2/https';
import { parseRequest, systemPrompt, userPrompt, type RangeNews } from './prompt.js';
import { askChain, type AiProvider } from './providers.js';

/** Questions a day per user: admins get more to try it out. */
export const DAILY_LIMIT = 20;
export const ADMIN_DAILY_LIMIT = 60;
/** INDAB's day, for the daily limit. */
const TIME_ZONE = 'America/La_Paz';

/** The Firestore reads and writes the chart AI needs, so tests can run without Firestore. */
export interface AiStore {
  role(uid: string): Promise<string | undefined>;
  tradingEnabled(uid: string): Promise<boolean>;
  /** marketNews releases with `time` between from and to (seconds), oldest first. */
  news(from: number, to: number): Promise<RangeNews[]>;
  /**
   * Counts one question for `uid` on `day` (aiUsage/{uid}) unless `limit` were passed; returns
   * the count after it, or null when the limit was already reached.
   */
  reserve(uid: string, day: string, limit: number): Promise<number | null>;
  /** Gives back a question that got no answer. */
  refund(uid: string, day: string): Promise<void>;
}

export interface ChartAiAnswer {
  text: string;
  provider: string;
  /** Questions left today. */
  remaining: number;
  limit: number;
}

/** "2026-12-11" in La Paz. */
export function dayIn(now: number, timeZone = TIME_ZONE): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date(now));
}

export class ChartAiService {
  constructor(
    private readonly store: AiStore,
    private readonly providers: () => readonly AiProvider[],
    private readonly now: () => number = Date.now,
  ) {}

  /** Answers one question about a range of the "Operar" chart. */
  async ask(uid: string, emailVerified: boolean, data: unknown): Promise<ChartAiAnswer> {
    // Same people as the "Operar" tool: admins, or users an admin enabled it for.
    const role = await this.store.role(uid);
    const admin = role === 'admin' || role === 'superadmin';
    if (!admin && (!emailVerified || !(await this.store.tradingEnabled(uid)))) {
      throw new HttpsError('permission-denied', 'The trading tool is not enabled for this user.');
    }
    const req = parseRequest(data);
    const limit = admin ? ADMIN_DAILY_LIMIT : DAILY_LIMIT;
    const day = dayIn(this.now());
    const used = await this.store.reserve(uid, day, limit);
    if (used === null) {
      throw new HttpsError('resource-exhausted', 'Daily limit reached.', { limit });
    }
    // Releases a little before the range too: a move often starts on the bar of the release.
    const news = await this.store.news(req.from - 2 * req.barSeconds, req.to + req.barSeconds);
    const answer = await askChain(this.providers(), systemPrompt(req), userPrompt(req, news));
    if (!answer) {
      await this.store.refund(uid, day);
      throw new HttpsError('unavailable', 'The AI is busy, try again later.');
    }
    return { ...answer, remaining: Math.max(0, limit - used), limit };
  }
}
