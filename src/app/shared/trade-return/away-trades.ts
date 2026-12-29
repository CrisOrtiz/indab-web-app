import { Injectable } from '@angular/core';
import { AccountStream } from '../../features/funding/funding-stream.service';

/**
 * The open positions of the user's OTHER Operar accounts while Operar is off screen, for the
 * "Volver al gráfico" list (Cris, 2026-12-29: the list groups the open trades by account). Operar
 * itself only reads the account on screen; these come from INDAB's stream server, by cTrader
 * account id, for people the `liveCandles` flag lets in. Without it the list shows Operar's
 * account alone, as before.
 */
@Injectable({ providedIn: 'root' })
export class AwayTrades extends AccountStream<number> {
  protected readonly ask = 'trades';
  protected readonly answer = { live: 'o', error: 'o-error', key: 'a' };
  protected readonly feature = 'liveCandles' as const;
  protected keyOf(value: unknown): number | null {
    return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;
  }
}
