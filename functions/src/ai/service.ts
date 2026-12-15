import { HttpsError } from 'firebase-functions/v2/https';
import {
  parseRequest,
  systemPrompt,
  userPrompt,
  type ChartAiAction,
  type RangeNews,
} from './prompt.js';
import { askChain, type AiProvider } from './providers.js';
import {
  ANSWER_SCHEMA,
  digestPrompt,
  parseAnswer,
  parseDigest,
  type Digest,
  type PromptSource,
  type SourceRef,
  type StructuredAnswer,
} from './strategy.js';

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
  /** The answer's other parts and the sources it was given (none on older entries). */
  review: StructuredAnswer['review'];
  checklist: StructuredAnswer['checklist'];
  verdict: string | null;
  draw: StructuredAnswer['draw'];
  sources: SourceRef[];
}

/** A strategy source to digest: the user's (users/{uid}/strategySources) or INDAB's. */
export interface SourceToDigest {
  title: string;
  text: string;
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
  /**
   * The user's enabled strategy sources ("1".."5") and, unless they turned them off, INDAB's
   * published ones ("I1".."I5").
   */
  sources(uid: string): Promise<PromptSource[]>;
  /** A source to digest: `owner` null for INDAB's; null when it does not exist. */
  source(owner: string | null, id: string): Promise<SourceToDigest | null>;
  /** Writes the digest (summary and rules, status ready) or marks the source failed. */
  saveDigest(owner: string | null, id: string, digest: Digest | null): Promise<void>;
}

export interface ChartAiAnswer extends StructuredAnswer {
  sources: SourceRef[];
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
    const { limit, day, used } = await this.reserve(uid, admin);
    // Releases a little before the range too: a move often starts on the bar of the release.
    const news = await this.store.news(req.from - 2 * req.barSeconds, req.to + req.barSeconds);
    // Sources are help, not a must: the chart still answers without them.
    const sources = await this.store.sources(uid).catch(() => [] as PromptSource[]);
    const reply = await askChain(
      this.providers(),
      systemPrompt(req),
      userPrompt(req, news, sources),
      true,
      ANSWER_SCHEMA,
      req.image,
    );
    if (!reply) {
      await this.store.refund(uid, day);
      throw new HttpsError('unavailable', 'The AI is busy, try again later.');
    }
    const answer = parseAnswer(reply.text, {
      // The bars after the range only confirm RSI pivots: drawings stay within the range.
      bars: req.bars.filter((b) => b[0] <= req.to),
      barSeconds: req.barSeconds,
      drawings: req.drawings,
      refs: sources.map((s) => s.ref),
    });
    const refs: SourceRef[] = sources.map(({ ref, title, kind, official }) => ({
      ref,
      title,
      kind,
      official,
    }));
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
          ...answer,
          sources: refs,
          provider: reply.provider,
        },
        HISTORY_KEEP,
      )
      // The answer matters more than its copy in the history.
      .catch(() => null);
    return {
      ...answer,
      sources: refs,
      provider: reply.provider,
      remaining: Math.max(0, limit - used),
      limit,
      id,
    };
  }

  /**
   * Reads a new strategy source and writes its summary and rules (the "¿Cumple mi plan?"
   * checklist's base). Counts as one question; INDAB's sources are for admins.
   */
  async digest(uid: string, emailVerified: boolean, data: unknown): Promise<Digest> {
    const d = (data ?? {}) as Record<string, unknown>;
    const official = d['official'] === true;
    const id = typeof d['id'] === 'string' ? d['id'] : '';
    if (!/^[si][1-5]$/.test(id) || (official ? id[0] !== 'i' : id[0] !== 's')) {
      throw new HttpsError('invalid-argument', 'Unknown source.');
    }
    const lang = ['es', 'en', 'pt'].includes(d['lang'] as string) ? (d['lang'] as string) : 'es';
    const role = await this.store.role(uid);
    const admin = role === 'admin' || role === 'superadmin';
    if (official ? !admin : !admin && (!emailVerified || !(await this.store.tradingEnabled(uid)))) {
      throw new HttpsError('permission-denied', 'Not allowed.');
    }
    const owner = official ? null : uid;
    const source = await this.store.source(owner, id);
    if (!source) throw new HttpsError('not-found', 'No such source.');
    const { day } = await this.reserve(uid, admin);
    const [system, user] = digestPrompt(lang, source.title, source.text);
    const reply = await askChain(this.providers(), system, user, true);
    const digest = reply ? parseDigest(reply.text) : null;
    if (!digest) {
      await this.store.refund(uid, day);
      await this.store.saveDigest(owner, id, null);
      throw new HttpsError('unavailable', 'The AI is busy, try again later.');
    }
    await this.store.saveDigest(owner, id, digest);
    return digest;
  }

  /** Counts one question against the user's daily limit, or refuses past it. */
  private async reserve(uid: string, admin: boolean) {
    const limit = admin ? ADMIN_DAILY_LIMIT : dailyLimit(await this.tradingUsers());
    const day = dayIn(this.now());
    const used = await this.store.reserve(uid, day, limit);
    if (used === null) {
      throw new HttpsError('resource-exhausted', 'Daily limit reached.', { limit });
    }
    return { limit, day, used };
  }

  /** The count of users with Operar, read at most once an hour per server. */
  private async tradingUsers(): Promise<number> {
    if (!this.users || this.now() - this.users.at > COUNT_CACHE_MS) {
      this.users = { count: await this.store.tradingUsers(), at: this.now() };
    }
    return this.users.count;
  }
}
