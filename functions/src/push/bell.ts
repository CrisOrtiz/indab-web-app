import type { PushLang, PushMessage, PushTopic } from './send.js';

/**
 * The bell's notifications that the app writes (a mentor's note, a new evaluation or form, results,
 * a student's activity for those who follow it) also go out as push (Cris, 2026-12-15), each kind
 * a checkbox of the profile. The ones the server writes (price alerts, funded accounts) already
 * send their own push, so they are left out here.
 */
export type BellTopic = Extract<
  PushTopic,
  'note' | 'assigned' | 'results' | 'practiceFinished' | 'evaluationFinished' | 'examSubmitted'
>;

const BELL_TOPICS = new Set<string>([
  'note',
  'assigned',
  'results',
  'practiceFinished',
  'evaluationFinished',
  'examSubmitted',
]);

type Kind = 'practice' | 'evaluation' | 'exam';

/** What a bell entry holds (see AppNotification in src/app/core/models/notification.ts). */
export interface BellDoc {
  type?: unknown;
  kind?: unknown;
  refId?: unknown;
  contextId?: unknown;
  title?: unknown;
  actorName?: unknown;
}

const TEXTS: Record<
  PushLang,
  {
    note: (actor: string, kind: Kind, title: string) => string;
    assigned: (kind: Kind, title: string) => string;
    results: (title: string) => string;
    practiceFinished: (actor: string) => string;
    evaluationFinished: (actor: string, title: string) => string;
    examSubmitted: (actor: string, title: string) => string;
    open: string;
    someone: string;
  }
> = {
  es: {
    note: (actor, kind, title) =>
      kind === 'practice'
        ? `${actor} dejó una nota en tu práctica`
        : kind === 'evaluation'
          ? `${actor} dejó una nota en tu evaluación «${title}»`
          : `${actor} dejó una nota en tu examen «${title}»`,
    assigned: (kind, title) =>
      kind === 'exam'
        ? `Tienes un examen nuevo: «${title}»`
        : `Tienes una evaluación de práctica nueva: «${title}»`,
    results: (title) => `Ya están los resultados de «${title}»`,
    practiceFinished: (actor) => `${actor} terminó una práctica libre`,
    evaluationFinished: (actor, title) => `${actor} terminó la evaluación «${title}»`,
    examSubmitted: (actor, title) => `${actor} entregó el formulario «${title}»`,
    open: 'Toca para abrirlo en INDAB.',
    someone: 'Alguien',
  },
  en: {
    note: (actor, kind, title) =>
      kind === 'practice'
        ? `${actor} left a note on your practice`
        : kind === 'evaluation'
          ? `${actor} left a note on your evaluation “${title}”`
          : `${actor} left a note on your exam “${title}”`,
    assigned: (kind, title) =>
      kind === 'exam'
        ? `You have a new exam: “${title}”`
        : `You have a new practice evaluation: “${title}”`,
    results: (title) => `The results of “${title}” are out`,
    practiceFinished: (actor) => `${actor} finished a free practice`,
    evaluationFinished: (actor, title) => `${actor} finished the evaluation “${title}”`,
    examSubmitted: (actor, title) => `${actor} handed in the form “${title}”`,
    open: 'Tap to open it in INDAB.',
    someone: 'Someone',
  },
  pt: {
    note: (actor, kind, title) =>
      kind === 'practice'
        ? `${actor} deixou uma nota na sua prática`
        : kind === 'evaluation'
          ? `${actor} deixou uma nota na sua avaliação “${title}”`
          : `${actor} deixou uma nota na sua prova “${title}”`,
    assigned: (kind, title) =>
      kind === 'exam'
        ? `Você tem uma prova nova: “${title}”`
        : `Você tem uma avaliação de prática nova: “${title}”`,
    results: (title) => `Os resultados de “${title}” já saíram`,
    practiceFinished: (actor) => `${actor} terminou uma prática livre`,
    evaluationFinished: (actor, title) => `${actor} terminou a avaliação “${title}”`,
    examSubmitted: (actor, title) => `${actor} entregou o formulário “${title}”`,
    open: 'Toque para abrir no INDAB.',
    someone: 'Alguém',
  },
};

const str = (value: unknown, max = 120): string =>
  typeof value === 'string' ? value.trim().slice(0, max) : '';

/** An id the site's links can carry: what the rules let the app write. */
const safeId = (value: unknown): string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value) ? value : '';

/** The page the bell opens for it (mirrors notificationLink in the app). */
function bellUrl(type: BellTopic, kind: Kind, refId: string, contextId: string): string {
  switch (type) {
    case 'note':
      return kind === 'exam' && contextId
        ? `/academy/exams/${contextId}`
        : `/academy/practice/sessions/${refId}`;
    case 'assigned':
      return kind === 'exam' ? `/academy/exams/${refId}` : '/academy/practice';
    case 'results':
      return kind === 'exam' ? `/academy/exams/${refId}` : '/academy/ranking';
    case 'examSubmitted':
      return contextId ? `/admin/forms/${contextId}?submission=${refId}` : '/admin/forms';
    default:
      return `/academy/practice/sessions/${refId}`;
  }
}

/** The push of a new bell entry, or null when the server already sent it or it is unknown. */
export function bellPush(
  id: string,
  doc: BellDoc,
): { topic: BellTopic; message: (lang: PushLang) => PushMessage } | null {
  const type = typeof doc.type === 'string' && BELL_TOPICS.has(doc.type) ? doc.type : null;
  if (!type) return null;
  const topic = type as BellTopic;
  const kind: Kind =
    doc.kind === 'evaluation' || doc.kind === 'exam' ? doc.kind : 'practice';
  const refId = safeId(doc.refId);
  if (!refId) return null;
  const url = bellUrl(topic, kind, refId, safeId(doc.contextId));
  const title = str(doc.title);
  return {
    topic,
    message: (lang) => {
      const t = TEXTS[lang];
      const actor = str(doc.actorName, 60) || t.someone;
      const text = {
        note: () => t.note(actor, kind, title),
        assigned: () => t.assigned(kind, title),
        results: () => t.results(title),
        practiceFinished: () => t.practiceFinished(actor),
        evaluationFinished: () => t.evaluationFinished(actor, title),
        examSubmitted: () => t.examSubmitted(actor, title),
      }[topic]();
      return { title: text, body: t.open, url, tag: `bell-${id}` };
    },
  };
}
