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
const PAD = { top: 16, right: 16, bottom: 28, left: 72 };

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
  /** Drawdown floor, or null. */
  readonly floor = input<number | null>(null);
  /** The owner's goal lines for this view. */
  readonly goals = input<ChartGoal[]>([]);

  protected readonly width = W;
  protected readonly height = H;
  protected readonly hover = signal<number | null>(null);
  protected readonly money = money;
  protected readonly compact = compactMoney;
  protected readonly dayDate = dayDate;

  private readonly range = computed(() => {
    const values = [
      ...this.points().map((p) => p.balance),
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

  protected x(i: number): number {
    const n = this.points().length;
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

  protected readonly ticks = computed(() => {
    const { min, max } = this.range();
    return [0, 0.5, 1].map((f) => min + (max - min) * f);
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
    const i = n <= 1 ? 0 : Math.round(((px - PAD.left) / inner) * (n - 1));
    this.hover.set(Math.min(n - 1, Math.max(0, i)));
  }
}
