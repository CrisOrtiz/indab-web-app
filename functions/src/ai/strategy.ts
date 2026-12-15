import { HttpsError } from 'firebase-functions/v2/https';
import type { Bar } from './prompt.js';
import { anchorPoint } from './swings.js';

/**
 * "Mi estrategia" (Cris, 2026-12-12): sources each user uploads (a PDF's text, pasted text or a
 * note), like NotebookLM, plus INDAB's official ones. The chart AI answers from them, cites them
 * ([1], [I1]), reviews the user's drawings and checks a setup against the rules ("¿Cumple mi
 * plan?"). It can also suggest drawings, which the user keeps or discards one by one.
 */

/** A drawing on the chart as the page sends it (ids are the chart's). */
export interface AiDrawing {
  id: number;
  kind: string;
  points: { time: number; price: number }[];
  /** Long/short position: the stop loss. */
  stop?: number;
  /** The user's own name for it on the chart ("OB 4h", "Soporte semanal"). */
  label?: string;
}

/** A source in the prompt: the user's are "1".."5", INDAB's "I1".."I5". */
export interface PromptSource {
  ref: string;
  title: string;
  kind: string;
  official: boolean;
  summary: string;
  rules: { text: string; page: number | null }[];
  text: string;
}

/** What the page shows under an answer: the sources it was given, without their text. */
export interface SourceRef {
  ref: string;
  title: string;
  kind: string;
  official: boolean;
}

export type Verdict = 'ok' | 'warn' | 'bad';

/** The AI's verdict on one of the user's drawings, with the points that would fix it. */
export interface DrawingReview {
  id: number;
  status: Verdict;
  note: string;
  fix: { time: number; price: number }[] | null;
}

export interface ChecklistItem {
  status: 'ok' | 'bad' | 'unknown';
  rule: string;
  cites: string[];
}

/** A drawing the AI suggests (dashed on the chart until the user keeps or discards it). */
export interface SuggestedDrawing {
  kind: SuggestionKind;
  label: string;
  points: { time: number; price: number }[];
  stop: number | null;
  /** Parallel channel: the price distance of its parallel line from the first one. */
  offset?: number;
}

/** The parts of an answer besides its text; empty lists when the model left them out. */
export interface StructuredAnswer {
  text: string;
  review: DrawingReview[];
  checklist: ChecklistItem[];
  verdict: string | null;
  draw: SuggestedDrawing[];
}

/** Drawing tools the AI can suggest, with how many points each takes. */
export const SUGGESTION_POINTS = {
  hray: 1,
  trend: 2,
  arrow: 2,
  rect: 2,
  fib: 2,
  long: 2,
  short: 2,
  // Chart patterns (Cris, 2026-12-15): the chart's own tools, so the user keeps them as drawings.
  channel: 3,
  headshoulders: 7,
  trianglepattern: 4,
  abcd: 4,
  xabcd: 5,
  elliott: 6,
  abc: 4,
  // A price alert at a possible entry (Cris, 2026-12-15): the student accepts it like a drawing
  // and gets a notification when the price gets there.
  alert: 1,
} as const;
export type SuggestionKind = keyof typeof SUGGESTION_POINTS;
/** Suggestions whose points are swing highs and lows: they go onto the wick they meant. */
const PATTERN_KINDS: ReadonlySet<SuggestionKind> = new Set<SuggestionKind>([
  'headshoulders',
  'trianglepattern',
  'abcd',
  'xabcd',
  'elliott',
  'abc',
]);

/** Longest label of a drawing (the chart's limit too). */
export const LABEL_MAX = 40;

/** A drawing's label as plain text on one line, or undefined when there is none. */
export function cleanLabel(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const label = raw.replace(/[\u0000-\u001f"]+/g, ' ').replace(/\s+/g, ' ').trim();
  return label ? label.slice(0, LABEL_MAX) : undefined;
}

/** Drawings sent with one question, and suggestions kept from one answer. */
export const DRAWINGS_MAX = 40;
/** Points of the drawing that takes the most: a head and shoulders pattern (7). */
export const DRAWING_POINTS_MAX = 7;
export const SUGGESTIONS_MAX = 8;
/** Characters of one source kept in Firestore (rules), and of all sources put in one prompt. */
export const SOURCE_TEXT_MAX = 40_000;
export const PROMPT_SOURCES_MAX = 100_000;
/** Bars past the last one a suggestion may reach (a position's target, a ray). */
const FUTURE_BARS = 60;

const invalid = (message: string) => new HttpsError('invalid-argument', message);
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** The drawings of the request, checked; anything off is an `invalid-argument`. */
export function parseDrawings(raw: unknown): AiDrawing[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > DRAWINGS_MAX) throw invalid('Bad drawings.');
  return raw.map((item) => {
    const d = (item ?? {}) as Record<string, unknown>;
    const kind = typeof d['kind'] === 'string' ? d['kind'] : '';
    if (!Number.isInteger(d['id']) || !/^[a-z]{2,20}$/.test(kind)) throw invalid('Bad drawing.');
    const points = Array.isArray(d['points']) ? d['points'] : [];
    if (!points.length || points.length > DRAWING_POINTS_MAX) throw invalid('Bad drawing.');
    const parsed = points.map((p) => {
      const { time, price } = (p ?? {}) as Record<string, unknown>;
      if (!finite(time) || !finite(price)) throw invalid('Bad drawing.');
      return { time, price };
    });
    return {
      id: d['id'] as number,
      kind,
      points: parsed,
      ...(finite(d['stop']) ? { stop: d['stop'] } : {}),
      ...(cleanLabel(d['label']) ? { label: cleanLabel(d['label']) } : {}),
    };
  });
}

const NAMES: Record<string, string> = {
  hline: 'horizontal line',
  hray: 'horizontal ray',
  trend: 'trend line',
  ray: 'ray',
  extended: 'extended line',
  arrow: 'arrow',
  vline: 'vertical line',
  channel: 'parallel channel',
  rect: 'rectangle (a zone the user marked, e.g. an order block, FVG or supply/demand zone)',
  fib: 'Fibonacci retracement',
  gann: 'Gann box',
  long: 'long position (entry, target, stop)',
  short: 'short position (entry, target, stop)',
  range: 'price range measure',
  elliott: 'Elliott impulse wave (0-5)',
  abc: 'Elliott correction (A-B-C)',
  elliotttriangle: 'Elliott triangle (start, A-B-C-D-E)',
  elliottdouble: 'Elliott double combination (start, W-X-Y)',
  elliotttriple: 'Elliott triple combination (start, W-X-Y-X-Z)',
  vprofile: 'fixed range volume profile',
  fibext: 'trend-based Fibonacci extension (move P1 to P2, projected from P3)',
  fibchannel: 'Fibonacci channel',
  fibtime: 'Fibonacci time zones',
  fibfan: 'Fibonacci speed resistance fan',
  fibtrendtime: 'trend-based Fibonacci time',
  fibcircles: 'Fibonacci circles',
  fibspiral: 'Fibonacci spiral',
  fibarcs: 'Fibonacci speed resistance arcs',
  fibwedge: 'Fibonacci wedge',
  pitchfan: 'pitchfan',
  gannfixed: 'Gann square (fixed)',
  gannsquare: 'Gann square',
  gannfan: 'Gann fan',
  xabcd: 'XABCD harmonic pattern (points X, A, B, C, D)',
  cypher: 'Cypher harmonic pattern (points X, A, B, C, D)',
  headshoulders:
    'head and shoulders pattern (P1 start, P2 left shoulder, P3 neckline low, P4 head, ' +
    'P5 neckline low, P6 right shoulder, P7 end; the neckline joins P3 and P5)',
  abcd: 'ABCD pattern (points A, B, C, D)',
  trianglepattern: 'triangle pattern (points A, B, C, D)',
  threedrives: 'three drives pattern (start, drive 1, A, drive 2, B, drive 3)',
};

/** One line per drawing for the prompt, with its points (and a Fibonacci's main levels). */
export function describeDrawing(
  d: AiDrawing,
  p: (n: number) => string,
  when: (t: number) => string,
): string {
  const name = NAMES[d.kind] ?? d.kind;
  const pts = d.points
    .map((pt, i) => `P${i + 1} ${pt.time} = ${when(pt.time)} @ ${p(pt.price)}`)
    .join('; ');
  const extra: string[] = [];
  if (d.kind === 'fib' && d.points.length >= 2) {
    // The chart draws a retracement from the end of the move (0, second point) to its start (1).
    const [a, b] = d.points;
    const level = (r: number) => `${r} = ${p(b.price + (a.price - b.price) * r)}`;
    extra.push(
      `P1 is the START of the move (level 1), P2 its END (level 0); levels ${[0.382, 0.5, 0.618, 0.786].map(level).join(', ')}`,
    );
  }
  if ((d.kind === 'long' || d.kind === 'short') && d.stop !== undefined) {
    extra.push(`P1 entry, P2 target, stop ${p(d.stop)}`);
  }
  if (d.kind === 'rect') extra.push('P1 and P2 are opposite corners');
  // The student's own label says what the drawing is (Cris, 2026-12-15).
  const label = d.label ? ` labelled "${d.label}" by the student` : '';
  return `- #${d.id} ${name}${label}: ${pts}${extra.length ? `. ${extra.join('. ')}` : ''}`;
}

/** The sources block of the prompt, cut to PROMPT_SOURCES_MAX characters of text in all. */
export function sourcesBlock(sources: readonly PromptSource[]): string[] {
  if (!sources.length) return [];
  const share = Math.floor(PROMPT_SOURCES_MAX / sources.length);
  const lines = [
    '',
    'THE STUDENT’S STRATEGY SOURCES (their own trading plan and notes, and INDAB’s official ' +
      'ones). Base rules and checks on them and cite them inline as [1], [2], [I1]… right after ' +
      'the sentence they support. Never cite a source for something it does not say.',
  ];
  for (const s of sources) {
    lines.push('', `[${s.ref}] "${s.title}" (${s.official ? 'INDAB official' : s.kind})`);
    if (s.summary) lines.push(`Summary: ${s.summary}`);
    if (s.rules.length) {
      lines.push('Rules:');
      s.rules.forEach((r, i) =>
        lines.push(`  ${i + 1}. ${r.text}${r.page ? ` (page ${r.page})` : ''}`),
      );
    }
    const text = s.text.length > share ? `${s.text.slice(0, share)} …` : s.text;
    lines.push('Text:', '"""', text, '"""');
  }
  return lines;
}

/** The JSON every answer comes back as, described for the model. */
export const ANSWER_FORMAT = [
  'Reply with ONE JSON object and nothing else, with these keys:',
  '- "text": the answer for the student (plain text, short lines, "- " bullets, **bold** ' +
    'allowed; cite sources inline as [1] or [I1]).',
  '- "review": only when asked to review drawings, else []. One item per drawing: ' +
    '{"id": the drawing number, "status": "ok" | "warn" | "bad", "note": one or two sentences ' +
    'saying why (with exact prices, citing sources), "fix": the corrected points as ' +
    '[{"time": unix seconds of a bar, "price": number}, …] with the SAME number of points as the ' +
    'drawing, or null when it is fine or cannot be fixed}.',
  '- "checklist": only when asked whether the setup meets the plan, else []. One item per rule of ' +
    'the sources that applies: {"status": "ok" | "bad" | "unknown", "rule": the rule as met or ' +
    'not right now, short, "cites": ["1"]}.',
  '- "verdict": with a checklist, one short sentence on what the rules say to do now (wait, ' +
    'what is missing), else null. Never tell the student to buy or sell.',
  '- "draw": drawings that show what the text explains (at most 8; [] when none helps): ' +
    '{"kind": "hray" (support/resistance level or a neckline, 1 point: where it starts) | ' +
    '"rect" (a zone: 2 opposite corners) | "fib" (2 points: P1 start of the move, P2 its end) | ' +
    '"trend" | "arrow" (2 points; an arrow can show a pattern’s measured move) | "long" | ' +
    '"short" (P1 entry, P2 target at a later bar; "stop" price) | "channel" (3 points: P1 and ' +
    'P2 on one boundary, P3 a swing on the opposite boundary; channels, flags, rising or ' +
    'falling wedges are better as two "trend" lines) | "headshoulders" (7 points: P1 start, P2 ' +
    'left shoulder, P3 neckline, P4 head, P5 neckline, P6 right shoulder, P7 end; also the ' +
    'inverse one, with lows for shoulders and head) | "trianglepattern" (4 points A, B, C, D on ' +
    'alternating swings: triangles and wedges) | "abcd" (4 points) | "xabcd" (5 points X, A, B, ' +
    'C, D: harmonic patterns) | "elliott" (6 points: start and the ends of waves 1-5) | "abc" (4 ' +
    'points: start, A, B, C) | "alert" (1 point: a price where a possible entry of the plan ' +
    'would start, so the student is notified when the market gets there; only when the plan ' +
    'names that entry, at most 2), "label": 2-4 words (the pattern’s name; for an alert what ' +
    'to look for there), "points": [{"time": unix ' +
    'seconds of a bar in the data, "price": number}] in time order, "stop": number or null}. ' +
    'Use real prices and times from the data: a pattern’s points are the SWING POINTS listed, ' +
    'with their exact times and prices. When a block of the data gives an item ready "draw" ' +
    'objects (patterns, zones, structure breaks, candles found by code), copy them exactly, ' +
    'except one the student already has on the chart (listed in the data): never suggest a ' +
    'drawing twice, refer to theirs instead.',
].join('\n');

const POINT = {
  type: 'object',
  properties: { time: { type: 'integer' }, price: { type: 'number' } },
  required: ['time', 'price'],
};

/**
 * ANSWER_FORMAT as a JSON schema, for models that can be held to one (Gemini's structured
 * output): the reply then always parses, with known statuses and drawing tools (Cris,
 * 2026-12-15). parseAnswer still checks every value.
 */
export const ANSWER_SCHEMA = {
  type: 'object',
  properties: {
    text: { type: 'string' },
    review: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          status: { type: 'string', enum: ['ok', 'warn', 'bad'] },
          note: { type: 'string' },
          fix: { type: ['array', 'null'], items: POINT },
        },
        required: ['id', 'status', 'note', 'fix'],
      },
    },
    checklist: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: ['ok', 'bad', 'unknown'] },
          rule: { type: 'string' },
          cites: { type: 'array', items: { type: 'string' } },
        },
        required: ['status', 'rule', 'cites'],
      },
    },
    verdict: { type: ['string', 'null'] },
    draw: {
      type: 'array',
      maxItems: SUGGESTIONS_MAX,
      items: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: Object.keys(SUGGESTION_POINTS) },
          label: { type: 'string' },
          points: { type: 'array', minItems: 1, maxItems: DRAWING_POINTS_MAX, items: POINT },
          stop: { type: ['number', 'null'] },
        },
        required: ['kind', 'label', 'points', 'stop'],
      },
    },
  },
  required: ['text', 'review', 'checklist', 'verdict', 'draw'],
} as const;

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const pick = <T extends string>(v: unknown, list: readonly T[], fallback: T): T =>
  list.includes(v as T) ? (v as T) : fallback;

/** A bar's open time near `time`: snapped to the bars, or past the last on its grid. */
function snapTime(time: number, bars: readonly Bar[], barSeconds: number): number | null {
  if (!finite(time) || !bars.length) return null;
  const last = bars[bars.length - 1][0];
  if (time > last) {
    const steps = Math.round((time - last) / barSeconds);
    return steps > FUTURE_BARS ? null : last + steps * barSeconds;
  }
  if (time < bars[0][0] - barSeconds) return null;
  let best = bars[0][0];
  for (const b of bars) if (Math.abs(b[0] - time) < Math.abs(best - time)) best = b[0];
  return best;
}

/** Prices a suggestion may use: the bars' range, with as much again above and below. */
function priceGuard(bars: readonly Bar[]): (price: unknown) => price is number {
  const high = Math.max(...bars.map((b) => b[2]));
  const low = Math.min(...bars.map((b) => b[3]));
  const room = Math.max(high - low, Math.abs(high) * 0.001);
  return (price): price is number => finite(price) && price >= low - room && price <= high + room;
}

function points(raw: unknown, count: number, bars: readonly Bar[], barSeconds: number) {
  if (!Array.isArray(raw) || raw.length < count) return null;
  const okPrice = priceGuard(bars);
  const out: { time: number; price: number }[] = [];
  for (const item of raw.slice(0, count)) {
    const { time, price } = (item ?? {}) as Record<string, unknown>;
    const t = snapTime(time as number, bars, barSeconds);
    if (t === null || !okPrice(price)) return null;
    out.push({ time: t, price });
  }
  return out;
}

/**
 * Whether a pattern's points make sense: in time order, and a head and shoulders with its head
 * beyond both shoulders and the shoulders beyond the neckline (a top, or the inverse bottom).
 */
function pattern(kind: SuggestionKind, pts: readonly { time: number; price: number }[]): boolean {
  if (pts.some((pt, i) => i > 0 && pt.time <= pts[i - 1].time)) return false;
  if (kind !== 'headshoulders') return true;
  const [, left, neckA, head, neckB, right] = pts.map((pt) => pt.price);
  const up = head > neckA ? 1 : -1;
  return (
    (head - left) * up > 0 &&
    (head - right) * up > 0 &&
    (left - neckA) * up > 0 &&
    (right - neckB) * up > 0
  );
}

/**
 * A channel's third point as the chart keeps it: the price distance from the line through the
 * first two, measured at its bar (bars, not seconds: the chart skips weekends). Undefined when
 * the first two points share a bar.
 */
function channelOffset(
  pts: readonly { time: number; price: number }[],
  bars: readonly Bar[],
  barSeconds: number,
  index: ReadonlyMap<number, number>,
): number | undefined {
  const last = bars.length - 1;
  const at = (time: number) => index.get(time) ?? last + (time - bars[last][0]) / barSeconds;
  const [a, b, c] = pts;
  const [ia, ib, ic] = [at(a.time), at(b.time), at(c.time)];
  if (ia === ib) return undefined;
  const onLine = a.price + ((b.price - a.price) * (ic - ia)) / (ib - ia);
  return c.price - onLine;
}

/** The JSON object in the model's reply, if there is one (some wrap it in ```json fences). */
function jsonOf(raw: string): Record<string, unknown> | null {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const value = JSON.parse(raw.slice(start, end + 1)) as unknown;
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/**
 * The model's reply as an answer the page can trust: known statuses, sources and drawings only,
 * times on the chart's bars, prices near them, fixes with the drawing's number of points. A reply
 * that is not JSON is kept as the text alone.
 */
export function parseAnswer(
  raw: string,
  ctx: {
    bars: readonly Bar[];
    barSeconds: number;
    drawings: readonly AiDrawing[];
    refs: readonly string[];
  },
): StructuredAnswer {
  const json = jsonOf(raw);
  if (!json || typeof json['text'] !== 'string') {
    return { text: raw.trim(), review: [], checklist: [], verdict: null, draw: [] };
  }
  const byId = new Map(ctx.drawings.map((d) => [d.id, d]));
  const list = (v: unknown) => (Array.isArray(v) ? v : []);
  const review: DrawingReview[] = [];
  for (const item of list(json['review'])) {
    const r = (item ?? {}) as Record<string, unknown>;
    const drawing = byId.get(r['id'] as number);
    if (!drawing || review.some((x) => x.id === drawing.id)) continue;
    const status = pick(r['status'], ['ok', 'warn', 'bad'] as const, 'warn');
    const fix =
      status === 'ok' ? null : points(r['fix'], drawing.points.length, ctx.bars, ctx.barSeconds);
    review.push({ id: drawing.id, status, note: text(r['note'], 600), fix });
  }
  const checklist: ChecklistItem[] = list(json['checklist'])
    .slice(0, 12)
    .map((item) => {
      const c = (item ?? {}) as Record<string, unknown>;
      return {
        status: pick(c['status'], ['ok', 'bad', 'unknown'] as const, 'unknown'),
        rule: text(c['rule'], 240),
        cites: list(c['cites'])
          .map(String)
          .filter((ref) => ctx.refs.includes(ref))
          .slice(0, 4),
      };
    })
    .filter((c) => c.rule);
  const draw: SuggestedDrawing[] = [];
  const index = new Map(ctx.bars.map((b, i) => [b[0], i]));
  const near = closeness(ctx.bars, ctx.barSeconds);
  for (const item of list(json['draw'])) {
    if (draw.length >= SUGGESTIONS_MAX) break;
    const s = (item ?? {}) as Record<string, unknown>;
    const kind = s['kind'] as SuggestionKind;
    if (!(kind in SUGGESTION_POINTS)) continue;
    let pts = points(s['points'], SUGGESTION_POINTS[kind], ctx.bars, ctx.barSeconds);
    if (!pts) continue;
    if (PATTERN_KINDS.has(kind)) {
      pts = pts.map((pt) => anchorPoint(pt, ctx.bars, index));
      if (!pattern(kind, pts)) continue;
    }
    let offset: number | undefined;
    if (kind === 'channel') {
      offset = channelOffset(pts, ctx.bars, ctx.barSeconds, index);
      if (offset === undefined) continue;
      pts = pts.slice(0, 2);
    }
    let stop: number | null = null;
    if (kind === 'long' || kind === 'short') {
      const up = kind === 'long' ? 1 : -1;
      stop = finite(s['stop']) ? s['stop'] : null;
      // A position needs its target past the entry and its stop on the other side.
      if (stop === null || (pts[1].price - pts[0].price) * up <= 0) continue;
      if ((pts[0].price - stop) * up <= 0) continue;
      if (pts[1].time <= pts[0].time) continue;
    }
    // A suggestion the chart already has (one of the student's drawings, or an earlier one of
    // this answer) would only draw it twice (Cris, 2026-12-15).
    if ([...ctx.drawings, ...draw].some((d) => sameDrawing(kind, pts, d, near))) continue;
    draw.push({
      kind,
      label: text(s['label'], 40),
      points: pts,
      stop,
      ...(offset !== undefined ? { offset } : {}),
    });
  }
  const verdict = text(json['verdict'], 300);
  return {
    text: text(json['text'], 4000),
    review,
    checklist,
    verdict: checklist.length && verdict ? verdict : null,
    draw,
  };
}

/** How close two points must be to count as the same: 2 bars, a quarter of a mean bar. */
function closeness(bars: readonly Bar[], barSeconds: number) {
  const mean = bars.length ? bars.reduce((s, b) => s + b[2] - b[3], 0) / bars.length : 0;
  return { time: 2 * barSeconds, price: mean / 4 };
}

/** Kinds that draw the same thing on the chart: a level is a level, ray or full line. */
const SAME_KIND: Record<string, string> = { hline: 'hray' };

/**
 * Whether a suggestion repeats a drawing already on the chart: the same tool with every point
 * within `near` (a level only by its price; a zone by its corners, in any order).
 */
export function sameDrawing(
  kind: string,
  points: readonly { time: number; price: number }[],
  other: { kind: string; points: readonly { time: number; price: number }[] },
  near: { time: number; price: number },
): boolean {
  const k = (x: string) => SAME_KIND[x] ?? x;
  if (k(kind) !== k(other.kind) || !other.points.length || !points.length) return false;
  const price = (a: number, b: number) => Math.abs(a - b) <= near.price;
  const time = (a: number, b: number) => Math.abs(a - b) <= near.time;
  if (k(kind) === 'hray' || kind === 'alert') return price(points[0].price, other.points[0].price);
  if (kind === 'rect') {
    if (points.length < 2 || other.points.length < 2) return false;
    const box = (p: readonly { time: number; price: number }[]) => [
      Math.min(p[0].time, p[1].time),
      Math.max(p[0].time, p[1].time),
      Math.min(p[0].price, p[1].price),
      Math.max(p[0].price, p[1].price),
    ];
    const [a, b] = [box(points), box(other.points)];
    return time(a[0], b[0]) && time(a[1], b[1]) && price(a[2], b[2]) && price(a[3], b[3]);
  }
  // A channel's third point is its width: the first two say where it runs.
  const n = kind === 'channel' ? Math.min(points.length, 2) : points.length;
  if (other.points.length < n) return false;
  return points
    .slice(0, n)
    .every((p, i) => time(p.time, other.points[i].time) && price(p.price, other.points[i].price));
}

/** Prompt for a new source: a summary and the rules a checklist can check, as JSON. */
export function digestPrompt(lang: string, title: string, body: string): [string, string] {
  const language =
    lang === 'en' ? 'English' : lang === 'pt' ? 'Brazilian Portuguese' : 'Latin American Spanish';
  const system = [
    'You read a trader’s strategy document (their trading plan, notes or a course handout) for ' +
      'INDAB Academy, a trading school.',
    `Write in ${language}. Use only what the document says; never add rules of your own.`,
    'Reply with ONE JSON object and nothing else: {"summary": 2-4 sentences on the strategy ' +
      '(markets, timeframes, sessions, setups, risk), "rules": [{"text": one checkable rule, ' +
      'short and concrete, with its numbers, "page": the page number written as [page N] before ' +
      'it in the text, or null}]} with at most 15 rules, the most important first. If the ' +
      'document has no trading rules, return an empty list.',
  ].join('\n');
  return [system, `Document "${title}":\n"""\n${body.slice(0, SOURCE_TEXT_MAX)}\n"""`];
}

export interface Digest {
  summary: string;
  rules: { text: string; page: number | null }[];
}

/** The digest of a source from the model's reply; null when it is not the JSON asked for. */
export function parseDigest(raw: string): Digest | null {
  const json = jsonOf(raw);
  if (!json || typeof json['summary'] !== 'string') return null;
  const rules = (Array.isArray(json['rules']) ? json['rules'] : [])
    .map((item) => {
      const r = (item ?? {}) as Record<string, unknown>;
      const page = Number(r['page']);
      return {
        text: text(r['text'], 300),
        page: Number.isInteger(page) && page > 0 && page < 10_000 ? page : null,
      };
    })
    .filter((r) => r.text)
    .slice(0, 30);
  return { summary: text(json['summary'], 1500), rules };
}
