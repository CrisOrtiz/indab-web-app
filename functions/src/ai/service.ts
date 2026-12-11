import { HttpsError } from 'firebase-functions/v2/https';
import {
  parseRequest,
  systemPrompt,
  userPrompt,
  type ChartAiAction,
  type RangeNews,
} from './prompt.js';
import { askChain, type AiProvider } from './providers.js';

/**
 * Questions a day for everyone with Operar together, about what the free tiers answer (Cris,
 * 2026-12-11: the per-user limit follows how many users have Operar). Each user gets an equal
 * share, never under MIN_DAILY_LIMIT nor over MAX_DAILY_LIMIT; admins get their own allowance.
 */
export const DAILY_BUDGET = 1000;
export const MIN_DAILY_LIMIT = 5;
export const MAX_DAILY_LIMIT = 50;
export const ADMIN_DAILY_LIMIT = 60;
/** How long the count of users with Operar is reused before reading it again. */
const COUNT_CACHE_MS = 60 * 60 * 1000;

/** A user's share of the day's budget among `users` with Operar. */
export function dailyLimit(users: number): number {
  const share = Math.floor(DAILY_BUDGET / Math.max(1, users));
  return Math.min(MAX_DAILY_LIMIT, Math.max(MIN_DAILY_LIMIT, share));
}
/** INDAB's day, for the daily limit. */
const TIME_ZONE = 'America/La_Paz';

/** Questions kept in each user's history (users/{uid}/aiQuestions), newest first. */
export const HISTORY_KEEP = 25;

/** One question and its answer, kept in the user's history ("Mis preguntas a la IA"). */
export interface AiQuestion {
  symbol: string;
  barSeconds: number;
  /** Open times (seconds) of the range's first and last bar. */
  from: number;
  to: number;
  /** Bars inside the range. */
  bars: number;
  action: ChartAiAction;
  /** The user's own words (action `question`), else null. */
  question: string | null;
  text: string;
  provider: string;
}

/** The Firestore reads and writes the chart AI needs, so tests can run without Firestore. */
export interface AiStore {
  role(uid: string): Promise<string | undefined>;
  tradingEnabled(uid: string): Promise<boolean>;
  /** How many users an admin gave Operar (enrollments with `trading`). */
  tradingUsers(): Promise<number>;
  /** marketNews releases with `time` between from and to (seconds), oldest first. */
  news(from: number, to: number): Promise<RangeNews[]>;
  /**
   * Counts one question for `uid` on `day` (aiUsage/{uid}) unless `limit` were passed; returns
   * the count after it, or null when the limit was already reached.
   */
  reserve(uid: string, day: string, limit: number): Promise<number | null>;
  /** Gives back a question that got no answer. */
  refund(uid: string, day: string): Promise<void>;
  /** Adds a question to the user's history, keeping the newest `keep`; returns its id. */
  save(uid: string, question: AiQuestion, keep: number): Promise<string>;
}

export interface ChartAiAnswer {
  text: string;
  provider: string;
  /** Questions left today. */
  remaining: number;
  limit: number;
  /** The question in the user's history (users/{uid}/aiQuestions), null if it wasn't saved. */
  id: string | null;
}

/** "2026-12-11" in La Paz. */
export function dayIn(now: number, timeZone = TIME_ZONE): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date(now));
}

export class ChartAiService {
  private users: { count: number; at: number } | null = null;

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
    const limit = admin ? ADMIN_DAILY_LIMIT : dailyLimit(await this.tradingUsers());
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
    const id = await this.store
      .save(
        uid,
        {
          symbol: req.symbol,
          barSeconds: req.barSeconds,
          from: req.from,
          to: req.to,
          bars: req.bars.filter((b) => b[0] >= req.from && b[0] <= req.to).length,
          action: req.action,
          question: req.action === 'question' ? (req.question ?? null) : null,
          text: answer.text,
          provider: answer.provider,
        },
        HISTORY_KEEP,
      )
      // The answer matters more than its copy in the history.
      .catch(() => null);
    return { ...answer, remaining: Math.max(0, limit - used), limit, id };
  }

  /** The count of users with Operar, read at most once an hour per server. */
  private async tradingUsers(): Promise<number> {
    if (!this.users || this.now() - this.users.at > COUNT_CACHE_MS) {
      this.users = { count: await this.store.tradingUsers(), at: this.now() };
    }
    return this.users.count;
  }
}
