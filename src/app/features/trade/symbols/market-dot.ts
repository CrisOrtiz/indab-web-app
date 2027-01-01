import { Component, ElementRef, OnDestroy, computed, inject, input, signal } from '@angular/core';
import { TradeMarketStatus } from '../../../core/models/broker-trading';
import { I18n } from '../../../core/i18n/i18n.service';
import { TimeZoneService } from '../../../core/time-zone/time-zone.service';
import { lower, raise } from '../../../shared/top-layer/top-layer';
import { marketDay, seenText, weekdayText } from './market-day';

/** "1 h 20 min", "3 d 4 h", "12 min": how long until `at`, rounded to the minute. */
export function waitText(at: number, now: number): { d: number; h: number; m: number } {
  const minutes = Math.max(1, Math.round((at - now) / 60_000));
  return { d: Math.floor(minutes / 1440), h: Math.floor((minutes % 1440) / 60), m: minutes % 60 };
}

let nextId = 0;

/**
 * The market status dot by the symbol, like TradingView's: green open, red closed, orange close
 * only, grey disabled or unknown. Its label says when that changes. `now` comes from the page's
 * polling, so the text stays fresh without timers of its own.
 *
 * Hovering, focusing or tapping it opens TradingView's market tooltip (Cris, 2026-12-12): the
 * state, when it opens or closes, today's sessions on a 00:00-24:00 bar with a mark at the time
 * now, and the time zone; when it opens or closes on a later day the bar runs on to that day,
 * so the gap up to it matches the countdown. Times are in the user's zone, like the chart's axis. While cTrader
 * can't be reached (`seenAt` set) it says what it shows is from then.
 */
@Component({
  selector: 'app-market-dot',
  host: {
    role: 'status',
    '[class]': 'status()?.quiet ? "quiet" : (status()?.state ?? "unknown")',
    '[attr.data-testid]': '"market-status"',
    '(document:click)': 'outside($event)',
    '(document:keydown.escape)': 'close()',
  },
  template: `
    <button
      type="button"
      class="trigger"
      [attr.aria-describedby]="id"
      [attr.aria-expanded]="open()"
      (click)="toggle()"
      (mouseenter)="place()"
      (focus)="place()"
      (mouseleave)="settle()"
      (blur)="settle()"
    >
      <span class="dot" aria-hidden="true"></span>
      <span class="label">{{ label() }}</span>
    </button>
    <div
      class="tip"
      role="tooltip"
      popover="manual"
      [id]="id"
      [class.open]="open()"
      data-testid="market-tip"
    >
      <p class="tip-head">
        <span class="dot" aria-hidden="true"></span>
        <strong>{{ title() }}</strong>
      </p>
      <p class="tip-text">{{ text() }}</p>
      @if (day(); as d) {
        <div class="day" [class.days]="d.days.length > 1">
          @if (d.days.length === 1) {
            <span class="weekday">{{ weekday() }}</span>
          }
          <div class="bar" role="img" [attr.aria-label]="barLabel()" data-testid="market-day">
            @for (s of d.open; track $index) {
              <span class="session" [style.left.%]="s.from" [style.width.%]="s.to - s.from"></span>
            }
            @for (c of d.days; track c.start; let first = $first) {
              @if (!first) {
                <span class="cut" [style.left.%]="c.at"></span>
              }
            }
            <span class="now" [style.left.%]="d.now"></span>
          </div>
          @if (d.days.length > 1) {
            <div class="names" data-testid="market-days">
              @for (c of dayNames(); track c.at) {
                <span [style.left.%]="c.at" [style.width.%]="c.width">{{ c.name }}</span>
              }
            </div>
          } @else {
            <span class="end start">00:00</span>
            <span class="end">24:00</span>
          }
        </div>
      }
      <p class="zone">{{ tip().zone(zoneLabel()) }}</p>
      @if (offlineText(); as o) {
        <p class="offline">{{ o }}</p>
      }
    </div>
  `,
  styleUrl: './market-dot.scss',
})
export class MarketDot implements OnDestroy {
  private readonly i18n = inject(I18n);
  private readonly zones = inject(TimeZoneService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly status = input<TradeMarketStatus | null>(null);
  readonly now = input(Date.now());
  /** When what is shown was read, while cTrader can't be reached; null when it is live. */
  readonly seenAt = input<number | null>(null);

  protected readonly id = `market-tip-${nextId++}`;
  protected readonly open = signal(false);
  protected readonly tip = computed(() => this.i18n.messages().trade.market.tip);

  protected readonly label = computed(() => {
    const t = this.i18n.messages().trade.market;
    const s = this.status();
    if (!s) return t.unknown;
    const wait = s.changeAt ? t.wait(waitText(s.changeAt, this.now())) : null;
    if (s.quiet) return t.quiet;
    switch (s.state) {
      case 'open':
        return wait ? t.openUntil(wait) : t.open;
      case 'closed':
        return s.holiday ? t.holiday : wait ? t.closedUntil(wait) : t.closed;
      case 'closeOnly':
        return t.closeOnly;
      default:
        return t.disabled;
    }
  });

  /** The tooltip's heading: the state alone ("Mercado cerrado"). */
  protected readonly title = computed(() => {
    const t = this.i18n.messages().trade.market;
    const s = this.status();
    if (!s) return t.unknown;
    if (s.quiet) return t.quiet;
    if (s.state === 'open') return t.open;
    if (s.state === 'closed') return s.holiday ? t.holiday : t.closed;
    return s.state === 'closeOnly' ? t.closeOnly : t.disabled;
  });

  /** "Este mercado está cerrado. Abre en 1 día y 3 horas." */
  protected readonly text = computed(() => {
    const t = this.i18n.messages().trade.market;
    const s = this.status();
    if (!s) return t.tip.unknownText;
    if (s.quiet) return t.tip.quietText;
    const wait = s.changeAt ? t.waitLong(waitText(s.changeAt, this.now())) : null;
    switch (s.state) {
      case 'open':
        return wait ? `${t.tip.openText} ${t.tip.closesIn(wait)}` : t.tip.openText;
      case 'closed':
        if (s.holiday) return t.tip.holidayText;
        return wait ? `${t.tip.closedText} ${t.tip.opensIn(wait)}` : t.tip.closedText;
      case 'closeOnly':
        return t.tip.closeOnlyText;
      default:
        return t.tip.disabledText;
    }
  });

  /** Today's bar, running on to the day the market opens or closes when that is not today. */
  protected readonly day = computed(() => {
    const s = this.status();
    return s?.sessions ? marketDay(s.sessions, this.now(), this.zones.zone(), s.changeAt) : null;
  });

  /** The day's name left of a one-day bar; a longer bar names its days under it instead. */
  protected readonly weekday = computed(() => {
    const d = this.day();
    return d && d.days.length === 1
      ? weekdayText(d.start, this.i18n.language(), this.zones.zone())
      : '';
  });

  /** "SÁB", "DOM": each day's name, centered under its stretch of the bar. */
  protected readonly dayNames = computed(() => {
    const d = this.day();
    if (!d) return [];
    return d.days.map((c, i) => {
      const next = d.days[i + 1]?.at ?? 100;
      return {
        at: c.at,
        width: next - c.at,
        name: weekdayText(c.start, this.i18n.language(), this.zones.zone()),
      };
    });
  });

  /** "Horario de hoy", or "Horario de hoy hasta el domingo" for a bar of several days. */
  protected readonly barLabel = computed(() => {
    const d = this.day();
    if (!d || d.days.length === 1) return this.tip().today;
    const last = d.days[d.days.length - 1].start;
    return this.tip().until(weekdayText(last, this.i18n.language(), this.zones.zone(), 'long'));
  });

  protected readonly zoneLabel = computed(() => this.zones.label(this.zones.zone(), this.now()));

  protected readonly offlineText = computed(() => {
    const at = this.seenAt();
    if (at == null) return null;
    return this.tip().offline(seenText(at, this.now(), this.i18n.language(), this.zones.zone()));
  });

  /** While the tooltip may show, scrolling moves it along with the dot. */
  private following = false;
  private readonly follow = () => {
    if (this.shown()) this.place();
    else this.hide();
  };

  /**
   * Puts the tooltip under the dot (above when there is no room), inside the screen. It is drawn
   * `position: fixed` in the page's top layer, so the chart's toolbar or a header that hides its
   * overflow never cuts it.
   */
  protected place(): void {
    const rect = this.host.nativeElement.getBoundingClientRect?.();
    const screen = globalThis.innerWidth || 0;
    const tip = this.tipElement();
    if (!rect || !screen || !tip) return;
    raise(tip);
    const shown = this.shown();
    const width = (shown && tip.offsetWidth) || Math.min(320, screen - 16);
    const height = (shown && tip.offsetHeight) || 190;
    const margin = 8;
    let left = rect.left;
    if (left + width > screen - margin) left = screen - margin - width;
    left = Math.max(margin, left);
    const room = (globalThis.innerHeight || 0) - rect.bottom - margin;
    const above = room < height && rect.top - margin - height >= margin;
    tip.classList.toggle('above', above);
    tip.style.left = `${Math.round(left)}px`;
    tip.style.top = `${Math.round(above ? rect.top - margin : rect.bottom + margin)}px`;
    if (shown) {
      // A transformed ancestor moves fixed boxes with it: undo that.
      const box = tip.getBoundingClientRect();
      const dx = box.left - left;
      const dy = above ? box.bottom - (rect.top - margin) : box.top - (rect.bottom + margin);
      if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
        tip.style.left = `${Math.round(left - dx)}px`;
        tip.style.top = `${Math.round(parseFloat(tip.style.top) - dy)}px`;
      }
    }
    if (!shown) globalThis.requestAnimationFrame?.(() => this.shown() && this.place());
    if (!this.following) {
      this.following = true;
      globalThis.addEventListener?.('scroll', this.follow, { capture: true, passive: true });
      globalThis.addEventListener?.('resize', this.follow, { passive: true });
    }
  }

  protected toggle(): void {
    this.open.set(!this.open());
    this.place();
    this.settle();
  }

  protected close(): void {
    this.open.set(false);
    this.settle();
  }

  /** Once the tooltip no longer shows (pointer or focus left, or closed), drops it. */
  protected settle(): void {
    const check = () => {
      if (!this.shown()) this.hide();
    };
    if (globalThis.requestAnimationFrame) globalThis.requestAnimationFrame(check);
    else check();
  }

  private hide(): void {
    lower(this.tipElement());
    this.stopFollowing();
  }

  private tipElement(): HTMLElement | null {
    return this.host.nativeElement.querySelector?.('.tip') ?? null;
  }

  private shown(): boolean {
    const tip = this.tipElement();
    return !!tip && getComputedStyle(tip).display !== 'none';
  }

  private stopFollowing(): void {
    this.following = false;
    globalThis.removeEventListener?.('scroll', this.follow, { capture: true });
    globalThis.removeEventListener?.('resize', this.follow);
  }

  ngOnDestroy(): void {
    this.hide();
  }

  protected outside(event: Event): void {
    if (this.open() && !this.host.nativeElement.contains(event.target as Node)) this.close();
  }
}
