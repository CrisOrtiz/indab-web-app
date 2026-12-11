/** A run of text in an AI answer, bold or not. */
export interface AnswerRun {
  text: string;
  bold: boolean;
}
/** A paragraph or a bullet list of an AI answer. */
export type AnswerBlock = { kind: 'p'; runs: AnswerRun[] } | { kind: 'ul'; items: AnswerRun[][] };

/** `**bold**` marks into runs. */
export function answerRuns(line: string): AnswerRun[] {
  return line
    .split(/(\*\*[^*]+\*\*)/)
    .filter(Boolean)
    .map((part) =>
      part.startsWith('**') && part.endsWith('**') && part.length > 4
        ? { text: part.slice(2, -2), bold: true }
        : { text: part, bold: false },
    );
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
