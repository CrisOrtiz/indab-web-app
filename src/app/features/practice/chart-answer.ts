/** A run of text in an AI answer, bold or not. */
export interface AnswerRun {
  text: string;
  bold: boolean;
  /** A citation of a strategy source ("1", "I1"): drawn as a small chip. */
  cite?: string;
}
/** A paragraph or a bullet list of an AI answer. */
export type AnswerBlock = { kind: 'p'; runs: AnswerRun[] } | { kind: 'ul'; items: AnswerRun[][] };

/** `**bold**` marks into runs, and citations like [1], [I2] or [1, 3] into cite runs. */
export function answerRuns(line: string): AnswerRun[] {
  return line
    .split(/(\*\*[^*]+\*\*)/)
    .filter(Boolean)
    .flatMap((part) =>
      part.startsWith('**') && part.endsWith('**') && part.length > 4
        ? [{ text: part.slice(2, -2), bold: true }]
        : citeRuns(part),
    );
}

const CITES = /\[((?:I?[1-9])(?:\s*,\s*I?[1-9])*)\]/g;

function citeRuns(text: string): AnswerRun[] {
  const runs: AnswerRun[] = [];
  let at = 0;
  for (const match of text.matchAll(CITES)) {
    const before = text.slice(at, match.index).replace(/\s+$/, '');
    if (before) runs.push({ text: before, bold: false });
    for (const ref of match[1].split(','))
      runs.push({ text: ref.trim(), bold: false, cite: ref.trim() });
    at = match.index + match[0].length;
  }
  const rest = text.slice(at);
  if (rest) runs.push({ text: rest, bold: false });
  return runs;
}

/**
 * The model's plain text (short paragraphs, "- " or "* " bullets, **bold**) as blocks the
 * template renders with elements, never as HTML, so nothing in an answer can run as markup.
 */
export function formatAnswer(text: string): AnswerBlock[] {
  const blocks: AnswerBlock[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim().replace(/^#+\s*/, '');
    if (!line) continue;
    const bullet = /^(?:[-*•]|\d+[.)])\s+(.*)$/.exec(line);
    const last = blocks[blocks.length - 1];
    if (bullet) {
      const runs = answerRuns(bullet[1]);
      if (last?.kind === 'ul') last.items.push(runs);
      else blocks.push({ kind: 'ul', items: [runs] });
    } else {
      blocks.push({ kind: 'p', runs: answerRuns(line) });
    }
  }
  return blocks;
}
