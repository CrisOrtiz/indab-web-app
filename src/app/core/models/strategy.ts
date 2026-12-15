import type { Timestamp } from 'firebase/firestore';

/**
 * "Mi estrategia" (Cris, 2026-12-12): sources the chart AI answers from, like NotebookLM. Each
 * user keeps up to five (`users/{uid}/strategySources/s1..s5`); admins publish up to five of
 * INDAB's (`strategySources/i1..i5`). The browser stores the text (a PDF's is read in the
 * browser, so no file storage is needed); the `strategyDigest` function adds the summary and
 * the rules "¿Cumple mi plan?" checks.
 */
export type StrategySourceKind = 'pdf' | 'text' | 'note';
export type StrategySourceStatus = 'pending' | 'ready' | 'failed';

export interface StrategyRule {
  text: string;
  /** The PDF page it comes from, when known. */
  page: number | null;
}

export interface StrategySource {
  id: string;
  title: string;
  kind: StrategySourceKind;
  text: string;
  /** Pages of the PDF (0 for text and notes). */
  pages: number;
  /** Given to the AI (for INDAB's: published). */
  enabled: boolean;
  status: StrategySourceStatus;
  summary: string;
  rules: StrategyRule[];
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

/** Sources each user may keep, and INDAB may publish. */
export const STRATEGY_SLOTS = ['s1', 's2', 's3', 's4', 's5'] as const;
export const OFFICIAL_SLOTS = ['i1', 'i2', 'i3', 'i4', 'i5'] as const;
/** Characters of text kept per source (firestore.rules), and the size of a PDF the page reads. */
export const SOURCE_TEXT_MAX = 40_000;
export const SOURCE_FILE_MAX = 5 * 1024 * 1024;
export const SOURCE_TITLE_MAX = 120;
export const SOURCE_RULES_MAX = 30;

/** A source as an answer cites it: "1".."5" the user's, "I1".."I5" INDAB's. */
export interface SourceRef {
  ref: string;
  title: string;
  kind: string;
  official: boolean;
}

export type DrawingVerdict = 'ok' | 'warn' | 'bad';

/** The AI's verdict on one of the user's drawings, and the points that would fix it. */
export interface DrawingReview {
  id: number;
  status: DrawingVerdict;
  note: string;
  fix: { time: number; price: number }[] | null;
}

export interface ChecklistItem {
  status: 'ok' | 'bad' | 'unknown';
  rule: string;
  cites: string[];
}

/** Tools the AI may draw with (functions/src/ai/strategy.ts SUGGESTION_POINTS). */
export type SuggestionKind =
  | 'hray'
  | 'trend'
  | 'arrow'
  | 'rect'
  | 'fib'
  | 'long'
  | 'short'
  // Chart patterns (Cris, 2026-12-15), drawn with the chart's own tools.
  | 'channel'
  | 'headshoulders'
  | 'trianglepattern'
  | 'abcd'
  | 'xabcd'
  | 'elliott'
  | 'abc'
  // A price alert at a possible entry (Cris, 2026-12-15): kept as an alert, not a drawing.
  | 'alert';

/** A drawing the AI suggests: dashed on the chart until the user keeps or discards it. */
export interface SuggestedDrawing {
  kind: SuggestionKind;
  label: string;
  points: { time: number; price: number }[];
  stop: number | null;
  /** Parallel channel: the price distance of its parallel line from the first one. */
  offset?: number;
}

/** The parts of an AI answer besides its text (empty on answers from before them). */
export interface AnswerParts {
  review: DrawingReview[];
  checklist: ChecklistItem[];
  verdict: string | null;
  draw: SuggestedDrawing[];
  sources: SourceRef[];
}

export const NO_PARTS: AnswerParts = {
  review: [],
  checklist: [],
  verdict: null,
  draw: [],
  sources: [],
};

/** The answer parts of a stored or returned answer, keeping only what looks right. */
export function answerParts(data: Record<string, unknown>): AnswerParts {
  const list = <T>(v: unknown) => (Array.isArray(v) ? (v as T[]) : []);
  return {
    review: list<DrawingReview>(data['review']),
    checklist: list<ChecklistItem>(data['checklist']),
    verdict: typeof data['verdict'] === 'string' ? data['verdict'] : null,
    draw: list<SuggestedDrawing>(data['draw']),
    sources: list<SourceRef>(data['sources']),
  };
}
