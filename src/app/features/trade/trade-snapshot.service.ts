import { Injectable, inject } from '@angular/core';
import { AuthService } from '../../core/auth/auth.service';
import { TradeSnapshot, clearSnapshots, readSnapshot, writeSnapshot } from './trade-snapshot';

/** Operar's last screen, kept in this browser for the signed-in user (see `TradeSnapshot`). */
@Injectable({ providedIn: 'root' })
export class TradeSnapshotService {
  private readonly auth = inject(AuthService);

  read(): TradeSnapshot | null {
    return readSnapshot(this.auth.user()?.uid);
  }

  write(snapshot: TradeSnapshot): void {
    writeSnapshot(this.auth.user()?.uid, snapshot);
  }

  clear(): void {
    clearSnapshots();
  }
}
