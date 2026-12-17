import {
  DEFAULT_DRAWING_COLOR,
  DrawingLook,
  applyLook,
  hexColor,
  lookOf,
  resetDrawing,
} from './drawing-style';
import type { ShapeDrawing } from './replay-chart';

/**
 * Drawing templates (Alejandro Peredo via Cris, 2026-12-17: "plantillas de dibujos para tener
 * diferentes configs del mismo dibujo"), as TradingView's: looks of a kind of drawing saved
 * under a name, to apply from its settings. One of each kind can be its default: new drawings
 * of that kind then start with it instead of with the last look used (`drawingStyles`).
 * Kept per user in `users/{uid}/settings/chart`, field `drawingTemplates`.
 */

/** A saved look of a kind of drawing. */
export interface DrawingTemplate {
  /** Stable id, so renaming keeps which one is the default. */
  id: string;
  name: string;
  look: DrawingLook;
  /** New drawings of its kind start with it. */
  isDefault?: true;
}

/** The user's templates, by kind of drawing. */
export type DrawingTemplates = Readonly<Record<string, readonly DrawingTemplate[]>>;

/** Longest template name. */
export const TEMPLATE_NAME_MAX = 40;
/** Most templates a kind of drawing keeps. */
export const MAX_TEMPLATES = 20;
/** Most kinds the user keeps templates for (there are about 40 tools). */
const MAX_KINDS = 60;

/** A name as kept: spaces tidied, cut to the limit; empty when there is none. */
export function templateName(raw: unknown): string {
  return typeof raw === 'string'
    ? raw.replace(/\s+/g, ' ').trim().slice(0, TEMPLATE_NAME_MAX).trim()
    : '';
}

/** The look of a template for `kind`, checked as a stored look is (`lookOf`). */
function cleanLook(kind: string, raw: unknown): DrawingLook {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const saved = raw as DrawingLook;
  return lookOf({
    ...saved,
    id: 0,
    kind: kind as ShapeDrawing['kind'],
    points: [],
    color: hexColor(saved.color) ?? DEFAULT_DRAWING_COLOR,
  } as ShapeDrawing);
}

/** The templates as read from the user's settings: only well formed ones, the rest dropped. */
export function readTemplates(value: unknown): Record<string, DrawingTemplate[]> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const all: Record<string, DrawingTemplate[]> = {};
  for (const [kind, raw] of Object.entries(value).slice(0, MAX_KINDS)) {
    if (!Array.isArray(raw)) continue;
    const list: DrawingTemplate[] = [];
    const ids = new Set<string>();
    let hasDefault = false;
    for (const item of raw) {
      if (list.length >= MAX_TEMPLATES) break;
      if (!item || typeof item !== 'object') continue;
      const { id, name, look, isDefault } = item as Partial<DrawingTemplate>;
      const clean = templateName(name);
      if (typeof id !== 'string' || !id || ids.has(id) || !clean) continue;
      ids.add(id);
      const template: DrawingTemplate = { id, name: clean, look: cleanLook(kind, look) };
      if (isDefault === true && !hasDefault) {
        template.isDefault = true;
        hasDefault = true;
      }
      list.push(template);
    }
    if (list.length) all[kind] = list;
  }
  return all;
}

/** A kind's templates, sorted by name as the menu shows them. */
export function templatesOf(templates: DrawingTemplates, kind: string): DrawingTemplate[] {
  return [...(templates[kind] ?? [])].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
  );
}

/** The template of `kind` called `name` (case and spaces aside), if any. */
export function templateNamed(
  templates: DrawingTemplates,
  kind: string,
  name: string,
): DrawingTemplate | undefined {
  const wanted = templateName(name).toLocaleLowerCase();
  return (templates[kind] ?? []).find((t) => t.name.toLocaleLowerCase() === wanted);
}

/** Whether another template can be saved for `kind` under `name` (a new one, not a rewrite). */
export function canAddTemplate(templates: DrawingTemplates, kind: string, name: string): boolean {
  return (
    !!templateName(name) &&
    (!!templateNamed(templates, kind, name) || (templates[kind] ?? []).length < MAX_TEMPLATES)
  );
}

function newId(list: readonly DrawingTemplate[]): string {
  const ids = new Set(list.map((t) => t.id));
  for (;;) {
    const id = Math.random().toString(36).slice(2, 10);
    if (id && !ids.has(id)) return id;
  }
}

function withKind(
  templates: DrawingTemplates,
  kind: string,
  list: DrawingTemplate[],
): Record<string, DrawingTemplate[]> {
  const next: Record<string, DrawingTemplate[]> = {};
  for (const [k, v] of Object.entries(templates)) next[k] = [...v];
  if (list.length) next[kind] = list;
  else delete next[kind];
  return next;
}

/**
 * The templates with `d`'s look saved as `name` for its kind: a template of that name takes the
 * new look (keeping its id and whether it is the default), otherwise a new one is added. The same
 * templates when the name is empty or the kind is full.
 */
export function saveTemplate(
  templates: DrawingTemplates,
  d: ShapeDrawing,
  name: string,
): Record<string, DrawingTemplate[]> {
  const clean = templateName(name);
  const list = [...(templates[d.kind] ?? [])];
  if (!clean || !canAddTemplate(templates, d.kind, clean)) return withKind(templates, d.kind, list);
  const look = lookOf(d);
  const same = templateNamed(templates, d.kind, clean);
  if (same) {
    return withKind(
      templates,
      d.kind,
      list.map((t) => (t.id === same.id ? { ...t, name: clean, look } : t)),
    );
  }
  return withKind(templates, d.kind, [...list, { id: newId(list), name: clean, look }]);
}

/** The templates with `kind`'s template `id` called `name`; unchanged if taken or empty. */
export function renameTemplate(
  templates: DrawingTemplates,
  kind: string,
  id: string,
  name: string,
): Record<string, DrawingTemplate[]> {
  const clean = templateName(name);
  const list = [...(templates[kind] ?? [])];
  const taken = templateNamed(templates, kind, clean);
  if (!clean || (taken && taken.id !== id)) return withKind(templates, kind, list);
  return withKind(
    templates,
    kind,
    list.map((t) => (t.id === id ? { ...t, name: clean } : t)),
  );
}

/** The templates without `kind`'s template `id`. */
export function removeTemplate(
  templates: DrawingTemplates,
  kind: string,
  id: string,
): Record<string, DrawingTemplate[]> {
  return withKind(
    templates,
    kind,
    (templates[kind] ?? []).filter((t) => t.id !== id),
  );
}

/** The templates with `id` as `kind`'s default, or none when `id` is null. */
export function setDefaultTemplate(
  templates: DrawingTemplates,
  kind: string,
  id: string | null,
): Record<string, DrawingTemplate[]> {
  return withKind(
    templates,
    kind,
    (templates[kind] ?? []).map((t) => {
      const { isDefault: _, ...rest } = t;
      return t.id === id ? { ...rest, isDefault: true } : rest;
    }),
  );
}

/**
 * The looks new drawings start with: the last one used of each kind (`drawingStyles`), or its
 * default template where it has one.
 */
export function startingLooks(
  looks: Readonly<Record<string, DrawingLook>>,
  templates: DrawingTemplates,
): Record<string, DrawingLook> {
  const next: Record<string, DrawingLook> = { ...looks };
  for (const [kind, list] of Object.entries(templates)) {
    const chosen = list.find((t) => t.isDefault);
    if (chosen) next[kind] = chosen.look;
  }
  return next;
}

/**
 * `d` with a template's look: first as its tool draws it, then the template's look on top, so
 * whatever the template leaves at the tool's own is put back too. Where it is, its label and
 * whether it is locked stay.
 */
export function applyTemplate(d: ShapeDrawing, template: DrawingTemplate): ShapeDrawing {
  return applyLook(resetDrawing(d), { [d.kind]: template.look });
}
