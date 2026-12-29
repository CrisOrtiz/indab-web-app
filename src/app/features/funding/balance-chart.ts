import { Component, computed, inject, input, signal } from '@angular/core';
import { I18n } from '../../core/i18n/i18n.service';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';
import { compactMoney, dayDate, money } from './funding-format';
import { ChartGoal } from './goal-lines';

export interface ChartPoint {
  date: string;
  balance: number;
}

const W = 640;
const H = 240;
// The right side holds each dashed line's value (Cris, 2026-12-16).
const PAD = { top: 16, right: 72, bottom: 28, left: 72 };
/** Least room between two line values, so they never sit on top of each other. */
const VALUE_GAP = 16;

/** Highest a value may be pushed, so it stays inside the chart. */
const VALUE_TOP = 10;

/**
 * A value at the chart's right edge: a dashed line's level, or the current balance (in green,
 * at the end of the balance line, Cris 2026-12-22).
 */
export interface LineValue {
  kind: 'goal' | 'floor' | 'target' | 'balance';
  tone?: number;
  y: number;
  text: string;
}

/**
 * Pushes values apart where two are too close to read both. The current balance stays next to
 * the end of its line: values above it move up and values below it move down, unless the top of
 * the chart runs out of room.
 */
export function spreadValues(values: LineValue[], gap = VALUE_GAP, top = -Infinity): LineValue[] {
  const sorted = [...values].sort((a, b) => a.y - b.y);
  const pin = sorted.findIndex((v) => v.kind === 'balance');
  for (let i = pin - 1; i >= 0; i--) {
    const max = sorted[i + 1].y - gap;
    if (sorted[i].y > max) sorted[i] = { ...sorted[i], y: max };
  }
  if (sorted.length && sorted[0].y < top) sorted[0] = { ...sorted[0], y: top };
  for (let i = 1; i < sorted.length; i++) {
    const min = sorted[i - 1].y + gap;
    if (sorted[i].y < min) sorted[i] = { ...sorted[i], y: min };
  }
  return sorted;
}

/**
 * The balance over time as an area, with the month's goal, the drawdown floor and the owner's
 * own goal lines (e.g. investors' returns) as dashed lines. Plain SVG drawn from the theme tokens, so it follows light and dark mode.
 */
@Component({
  selector: 'app-balance-chart',
  imports: [LocalDatePipe],
  templateUrl: './balance-chart.html',
  styleUrl: './balance-chart.scss',
})
export class BalanceChart {
  protected readonly i18n = inject(I18n);

  readonly points = input<ChartPoint[]>([]);
  /** Balance where the month's goal is met, or null. */
  readonly goal = input<number | null>(null);
  /**
   * Whether the month's goal is met, as the goal card counts it: only what was earned in the month
   * (money put in or taken out left aside), so the parent passes it instead of the chart comparing
   * the balance with the line (Cris, 2026-12-28).
   */
  readonly goalReached = input(false);
  /** Drawdown floor, or null. */
  readonly floor = input<number | null>(null);
  /** The owner's goal lines for this view. */
  readonly goals = input<ChartGoal[]>([]);
  /**
   * The balance right now with the open positions (Fondeos in real time, Cris 2026-12-29), or
   * null: a last point "Ahora" one step to the right, joined by a dashed line, since it is not
   * closed yet.
   */
  readonly now = input<number | null>(null);

  protected readonly width = W;
  protected readonly height = H;
  /** Where the plot ends and the line values start. */
  protected readonly edge = W - PAD.right;
  protected readonly hover = signal<number | null>(null);
  protected readonly money = money;
  protected readonly compact = compactMoney;
  protected readonly dayDate = dayDate;

  private readonly range = computed(() => {
    const values = [
      ...this.points().map((p) => p.balance),
      ...(this.nowPoint() ? [this.now()!] : []),
      ...[this.goal(), this.floor()].filter((v): v is number => v !== null),
      ...this.goals().map((g) => g.level),
    ];
    let min = Math.min(...values);
    let max = Math.max(...values);
    if (min === max) {
      min -= Math.max(1, Math.abs(min) * 0.01);
      max += Math.max(1, Math.abs(max) * 0.01);
    }
    const pad = (max - min) * 0.08;
    return { min: min - pad, max: max + pad };
  });

  /** Each dashed line's value and the current balance, placed at the right edge. */
  protected readonly lineValues = computed(() => {
    const goal = this.goal();
    const floor = this.floor();
    const now = this.nowPoint();
    const last = now ? now.balance : this.last();
    const values: LineValue[] = [
      ...(last !== null
        ? [{ kind: 'balance' as const, y: this.y(last), text: compactMoney(last) }]
        : []),
      ...(goal !== null
        ? [{ kind: 'goal' as const, y: this.y(goal), text: compactMoney(goal) }]
        : []),
      ...(floor !== null
        ? [{ kind: 'floor' as const, y: this.y(floor), text: compactMoney(floor) }]
        : []),
      ...this.goals().map((g) => ({
        kind: 'target' as const,
        tone: g.tone,
        y: this.y(g.level),
        text: compactMoney(g.level),
      })),
    ];
    return spreadValues(values, VALUE_GAP, VALUE_TOP);
  });

  /** The live point, drawn one step after the last closed day; null without one. */
  protected readonly nowPoint = computed(() => {
    const now = this.now();
    const n = this.points().length;
    return now === null || !n ? null : { i: n, balance: now };
  });

  protected x(i: number): number {
    const n = this.points().length + (this.nowPoint() ? 1 : 0);
    const inner = W - PAD.left - PAD.right;
    return PAD.left + (n <= 1 ? inner / 2 : (inner * i) / (n - 1));
  }

  protected y(value: number): number {
    const { min, max } = this.range();
    return PAD.top + (H - PAD.top - PAD.bottom) * (1 - (value - min) / (max - min));
  }

  protected readonly line = computed(() =>
    this.points()
      .map((p, i) => `${i ? 'L' : 'M'}${this.x(i).toFixed(1)},${this.y(p.balance).toFixed(1)}`)
      .join(' '),
  );

  protected readonly area = computed(() => {
    const n = this.points().length;
    if (!n) return '';
    const bottom = H - PAD.bottom;
    return `${this.line()} L${this.x(n - 1).toFixed(1)},${bottom} L${this.x(0).toFixed(1)},${bottom} Z`;
  });

  /**
   * The starting balance on the left, level with where the line begins (Cris, 2026-12-28), in the
   * line's color.
   */
  protected readonly startValue = computed(() => {
    const p = this.points();
    if (!p.length) return null;
    const y = Math.min(H - PAD.bottom, Math.max(VALUE_TOP, this.y(p[0].balance)));
    return { y, text: compactMoney(p[0].balance) };
  });

  /** The left axis values, leaving out any too close to the starting balance to read both. */
  protected readonly ticks = computed(() => {
    const { min, max } = this.range();
    const start = this.startValue();
    return [0, 0.5, 1]
      .map((f) => min + (max - min) * f)
      .filter((v) => !start || Math.abs(this.y(v) - start.y) >= VALUE_GAP);
  });

  /**
   * Goal lines whose name fits above them on the chart: one too close to a line already named
   * keeps only its legend entry, so names never overlap (phones make the gap tighter).
   */
  protected readonly tagged = computed(() => {
    const ids = new Set<string>();
    let lastY = -Infinity;
    for (const g of [...this.goals()].sort((a, b) => b.level - a.level)) {
      const y = this.y(g.level);
      if (y - lastY >= 26) {
        ids.add(g.id);
        lastY = y;
      }
    }
    return ids;
  });

  /** Latest balance, to tell which goal lines are reached. */
  protected readonly last = computed(() => {
    const p = this.points();
    return p.length ? p[p.length - 1].balance : null;
  });

  protected readonly up = computed(() => {
    const p = this.points();
    return p.length < 2 || p[p.length - 1].balance >= p[0].balance;
  });

  protected readonly label = computed(() => {
    const p = this.points();
    if (!p.length) return '';
    const fmt = (v: number) => money(v);
    return this.i18n
      .messages()
      .funding.chart.label(fmt(p[0].balance), fmt(p[p.length - 1].balance));
  });

  protected onMove(event: PointerEvent, svg: Element): void {
    const n = this.points().length;
    if (!n) return;
    const box = svg.getBoundingClientRect();
    const px = ((event.clientX - box.left) / box.width) * W;
    const inner = W - PAD.left - PAD.right;
    const slots = n + (this.nowPoint() ? 1 : 0);
    const i = slots <= 1 ? 0 : Math.round(((px - PAD.left) / inner) * (slots - 1));
    this.hover.set(Math.min(slots - 1, Math.max(0, i)));
  }
}
