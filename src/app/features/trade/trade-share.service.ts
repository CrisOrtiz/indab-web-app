import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { I18n } from '../../core/i18n/i18n.service';
import { TimeZoneService } from '../../core/time-zone/time-zone.service';
import type { TradeBar, TradeSymbol } from '../../core/models/broker-trading';
import { TradeService } from './trade.service';
import {
  SHARE_HEIGHT,
  SHARE_WIDTH,
  ShareCard,
  ShareTexts,
  ShareableTrade,
  drawShareCard,
  shareFees,
  shareFileName,
  sharePips,
  shareWindow,
  windowBars,
} from './trade-share';

/** The white INDAB mark drawn at the picture's top left (cut from public/logo.jpg). */
export const SHARE_MARK_URL = '/share-mark.png';

/** A closed trade to picture, with what the page already knows about it. */
export interface ShareRequest {
  account: number;
  trade: ShareableTrade;
  symbol: TradeSymbol;
  lots: number | null;
  currency: string;
}

/** The finished picture: the PNG, a link to show it, and its file name. */
export interface ShareImage {
  blob: Blob;
  url: string;
  name: string;
  title: string;
}

/** How a share ended: the system's share sheet, a download, or the user closed the sheet. */
export type ShareOutcome = 'shared' | 'downloaded' | 'cancelled';

/**
 * Makes the picture of a closed trade for the history tab and hands it to the phone's share
 * sheet (Web Share with a file), or downloads it where there is none (Cris, 2026-12-22).
 */
@Injectable({ providedIn: 'root' })
export class TradeShareService {
  private readonly document = inject(DOCUMENT);
  private readonly trade = inject(TradeService);
  private readonly i18n = inject(I18n);
  private readonly zones = inject(TimeZoneService);

  async prepare(request: ShareRequest): Promise<ShareImage> {
    const { trade, symbol } = request;
    const window = shareWindow(trade);
    let bars: TradeBar[] = [];
    try {
      const read = await this.trade.bars(
        request.account,
        trade.symbolId,
        window.period,
        window.count,
        window.to,
      );
      bars = windowBars(read, window.from, window.to);
    } catch {
      // The picture still works without its chart (e.g. after the server's read limit).
    }
    const card: ShareCard = {
      symbol: symbol.name,
      description: symbol.description,
      side: trade.side,
      net: trade.pnl,
      currency: request.currency,
      pips: sharePips(trade, symbol),
      durationMs: trade.openedAt != null ? trade.closedAt - trade.openedAt : null,
      fees: shareFees(trade),
      lots: request.lots,
      entry: trade.entry,
      exit: trade.exit,
      digits: symbol.digits,
      openedAt: trade.openedAt,
      closedAt: trade.closedAt,
      bars,
      barLabel: window.period,
    };
    const blob = await this.render(card, this.texts(card));
    const t = this.i18n.messages().trade.share;
    return {
      blob,
      url: URL.createObjectURL(blob),
      name: shareFileName(symbol.name, trade.closedAt),
      title: t.alt(symbol.name),
    };
  }

  /** Whether this browser can hand a picture to the system's share sheet. */
  canShare(image: ShareImage): boolean {
    const nav = this.document.defaultView?.navigator;
    if (!nav?.share || !nav.canShare) return false;
    try {
      return nav.canShare({ files: [this.file(image)] });
    } catch {
      return false;
    }
  }

  /**
   * Opens the share sheet with the picture; call it straight from a tap (Safari needs the tap).
   * Where the sheet is missing or refuses, the picture is downloaded instead.
   */
  async share(image: ShareImage): Promise<ShareOutcome> {
    const nav = this.document.defaultView?.navigator;
    if (nav && this.canShare(image)) {
      try {
        await nav.share({ files: [this.file(image)], title: image.title });
        return 'shared';
      } catch (e) {
        if ((e as { name?: string }).name === 'AbortError') return 'cancelled';
      }
    }
    this.download(image);
    return 'downloaded';
  }

  download(image: ShareImage): void {
    const link = this.document.createElement('a');
    link.href = image.url;
    link.download = image.name;
    link.rel = 'noopener';
    this.document.body.appendChild(link);
    link.click();
    link.remove();
  }

  /** Frees the picture's link once nothing shows it. */
  release(image: ShareImage | null): void {
    if (image) URL.revokeObjectURL(image.url);
  }

  /** Draws the picture and gives it back as a PNG (split out so tests can skip the canvas). */
  async render(card: ShareCard, texts: ShareTexts): Promise<Blob> {
    const canvas = this.document.createElement('canvas');
    canvas.width = SHARE_WIDTH;
    canvas.height = SHARE_HEIGHT;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas');
    await this.document.fonts?.ready.catch(() => undefined);
    drawShareCard(ctx, card, texts, await this.mark());
    return new Promise((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('png'))), 'image/png'),
    );
  }

  /** The picture's words in the user's language, and its times in the user's zone. */
  texts(card: Pick<ShareCard, 'side' | 'openedAt' | 'closedAt'>): ShareTexts {
    const m = this.i18n.messages().trade;
    const t = m.share;
    const zone = this.zones.zone();
    const language = this.i18n.language();
    const day = new Intl.DateTimeFormat(language, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: zone,
    });
    const time = new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZone: zone,
    });
    return {
      net: t.net,
      pips: t.pips,
      duration: t.duration,
      fees: t.fees,
      lots: t.lots,
      entry: t.entry,
      exit: t.exit,
      closedAt: t.closedAt,
      side: m.sides[card.side],
      footer: t.footer,
      date: day.format(card.closedAt).replace(/\./g, ''),
      openedTime: card.openedAt != null ? time.format(card.openedAt) : null,
      closedTime: time.format(card.closedAt),
    };
  }

  private file(image: ShareImage): File {
    return new File([image.blob], image.name, { type: 'image/png' });
  }

  private mark(): Promise<HTMLImageElement | null> {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = SHARE_MARK_URL;
    });
  }
}
