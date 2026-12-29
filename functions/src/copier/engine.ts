import {
  closeVolume,
  copyLabel,
  copyStops,
  copySymbolName,
  copyVolume,
  entryBlock,
} from './sizing.js';
import type {
  AccountMoney,
  CopierLogEntry,
  CopierSettings,
  CopyAccountConfig,
  CopyLink,
  CopyPosition,
  MasterEvent,
  MasterPosition,
  Side,
  SkipReason,
  SymbolSpec,
} from './types.js';

/**
 * What the engine asks of cTrader. The always-on server implements it on its shared connection
 * (functions/src/stream, the "real-time candles" work); tests use a fake.
 */
export interface CopierBroker {
  money(accountId: number): Promise<AccountMoney>;
  symbol(accountId: number, name: string): Promise<SymbolSpec | null>;
  /** Account-currency value of a 1.0 price move for volume 100 of the symbol (risk rule). */
  unitValue(accountId: number, symbol: SymbolSpec): Promise<number>;
  /** The account's open positions with an `INDAB:` label (the bot's copies). */
  positions(accountId: number): Promise<CopyPosition[]>;
  /**
   * A market order. SL/TP go as distances from the fill, so the copy is never unprotected; the
   * same `clientOrderId` on a retry keeps cTrader from opening it twice.
   */
  open(
    accountId: number,
    order: {
      symbol: SymbolSpec;
      side: Side;
      volume: number;
      label: string;
      clientOrderId: string;
      stopLossDistance: number | null;
      takeProfitDistance: number | null;
    },
  ): Promise<{ positionId: number; price: number; at: number }>;
  amend(
    accountId: number,
    positionId: number,
    stopLoss: number | null,
    takeProfit: number | null,
  ): Promise<void>;
  close(accountId: number, positionId: number, volume: number): Promise<void>;
}

/** Where the engine keeps its links and log (Firestore on the server, memory in tests). */
export interface CopierStore {
  settings(): CopierSettings | null;
  accounts(): CopyAccountConfig[];
  links(): Promise<CopyLink[]>;
  saveLink(link: CopyLink): Promise<void>;
  deleteLink(masterPositionId: number): Promise<void>;
  log(entry: CopierLogEntry): Promise<void>;
}

/** A cTrader refusal: its code is kept for the log, the page shows a plain reason. */
export class BrokerRefusal extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const blankLog = (at: number): CopierLogEntry => ({
  at,
  action: 'engine',
  outcome: 'done',
  masterPositionId: null,
  accountId: null,
  symbol: null,
  side: null,
  volume: null,
  lotSize: null,
  price: null,
  priceGap: null,
  latencyMs: null,
  reason: null,
  detail: null,
});

const detailOf = (error: unknown) =>
  (error instanceof BrokerRefusal
    ? `${error.code}: ${error.message}`
    : error instanceof Error
      ? error.message
      : String(error)
  ).slice(0, 300);

/** Dry-run copies get no real position; this id marks them in the links. */
export const DRY_POSITION = -1;

/**
 * The INDAB Bot (plan: https://claude.ai/artifact/RFdYdtyoJyeG4dusWLmkF2). Golden rule: when in
 * doubt it stops opening, but it never closes a copy on its own unless the master closed it or
 * the superadmin asked ("Cerrar todo").
 */
export class CopierEngine {
  /** Master positions followed now, by id (from the links and new entries). */
  readonly master = new Map<number, MasterPosition>();

  constructor(
    private readonly broker: CopierBroker,
    private readonly store: CopierStore,
    private readonly now: () => number = Date.now,
  ) {}

  /** Copies only go to active accounts that are not the master. */
  private copyAccounts(settings: CopierSettings): CopyAccountConfig[] {
    return this.store.accounts().filter((a) => a.accountId !== settings.masterAccountId);
  }

  private log(entry: Partial<CopierLogEntry>): Promise<void> {
    return this.store.log({ ...blankLog(this.now()), ...entry });
  }

  /** Loads the links kept from before a restart, so closes and SL/TP keep following. */
  async start(): Promise<void> {
    for (const link of await this.store.links()) {
      this.master.set(link.masterPositionId, {
        positionId: link.masterPositionId,
        symbol: link.symbol,
        side: link.side,
        volume: link.volume,
        entryPrice: link.entryPrice,
        stopLoss: link.stopLoss,
        takeProfit: link.takeProfit,
        openedAt: link.openedAt,
      });
    }
  }

  async handle(event: MasterEvent): Promise<void> {
    const settings = this.store.settings();
    if (!settings || settings.mode === 'off') return;
    switch (event.kind) {
      case 'opened':
        return this.opened(settings, event.position);
      case 'amended':
        return this.amended(settings, event.positionId, event.stopLoss, event.takeProfit);
      case 'closed':
        return this.closed(event.positionId, event.closedVolume, event.volumeBefore);
    }
  }

  private async opened(settings: CopierSettings, position: MasterPosition): Promise<void> {
    const base = {
      action: 'open' as const,
      masterPositionId: position.positionId,
      symbol: position.symbol,
      side: position.side,
    };
    const skipAll = (reason: SkipReason) => this.log({ ...base, outcome: 'skipped', reason });
    if (settings.paused) return skipAll('paused');
    if (this.now() - position.openedAt > settings.maxEntryDelaySec * 1000) return skipAll('late');

    this.master.set(position.positionId, position);
    const dryRun = settings.mode === 'dryRun';
    let masterBalance = 0;
    if (settings.masterAccountId != null) {
      try {
        masterBalance = (await this.broker.money(settings.masterAccountId)).balance;
      } catch {
        masterBalance = 0; // Only the balance rule needs it; it then skips with a reason.
      }
    }
    const link: CopyLink = {
      masterPositionId: position.positionId,
      symbol: position.symbol,
      side: position.side,
      volume: position.volume,
      entryPrice: position.entryPrice,
      stopLoss: position.stopLoss,
      takeProfit: position.takeProfit,
      openedAt: position.openedAt,
      dryRun,
      copies: [],
    };
    // Dry-run copies still open per account, so the positions limit works in the pilot too.
    const dryOpen = new Map<number, number>();
    for (const l of await this.store.links()) {
      for (const c of l.copies) {
        if (c.positionId === DRY_POSITION)
          dryOpen.set(c.accountId, (dryOpen.get(c.accountId) ?? 0) + 1);
      }
    }
    const results = await Promise.all(
      this.copyAccounts(settings).map((account) =>
        this.openCopy(
          settings,
          account,
          position,
          masterBalance,
          dryRun,
          dryOpen.get(account.accountId) ?? 0,
        ),
      ),
    );
    for (const copy of results) if (copy) link.copies.push(copy);
    await this.store.saveLink(link);
  }

  private async openCopy(
    settings: CopierSettings,
    account: CopyAccountConfig,
    position: MasterPosition,
    masterBalance: number,
    dryRun: boolean,
    dryOpenCount: number,
  ): Promise<CopyLink['copies'][number] | null> {
    const base = {
      action: 'open' as const,
      masterPositionId: position.positionId,
      accountId: account.accountId,
      side: position.side,
    };
    const name = copySymbolName(account, position.symbol);
    try {
      const [money, open, symbol] = await Promise.all([
        this.broker.money(account.accountId),
        dryRun ? Promise.resolve([]) : this.broker.positions(account.accountId),
        this.broker.symbol(account.accountId, name),
      ]);
      const openCount = dryRun ? dryOpenCount : open.length;
      const block = entryBlock(account, { openPositions: openCount, ...money });
      if (block) {
        await this.log({ ...base, symbol: name, outcome: 'skipped', reason: block });
        return null;
      }
      if (!symbol) {
        await this.log({ ...base, symbol: name, outcome: 'skipped', reason: 'noSymbol' });
        return null;
      }
      const sized = copyVolume({
        rule: account.rule,
        maxLots: account.maxLots,
        masterVolume: position.volume,
        masterBalance,
        copyBalance: money.balance,
        copySymbol: symbol,
        entry: position.entryPrice,
        stopLoss: position.stopLoss,
        unitValue:
          account.rule.kind === 'risk' ? await this.broker.unitValue(account.accountId, symbol) : 0,
      });
      if ('skip' in sized) {
        await this.log({ ...base, symbol: name, outcome: 'skipped', reason: sized.skip });
        return null;
      }
      if (dryRun) {
        await this.log({
          ...base,
          symbol: name,
          outcome: 'dryRun',
          volume: sized.volume,
          lotSize: symbol.lotSize,
          price: position.entryPrice,
        });
        return {
          accountId: account.accountId,
          positionId: DRY_POSITION,
          volume: sized.volume,
          entryPrice: position.entryPrice,
        };
      }
      const distance = (lvl: number | null) =>
        lvl == null ? null : Math.abs(lvl - position.entryPrice);
      const order = {
        symbol,
        side: position.side,
        volume: sized.volume,
        label: copyLabel(position.positionId),
        clientOrderId: `${copyLabel(position.positionId)}:${account.accountId}`,
        stopLossDistance: distance(position.stopLoss),
        takeProfitDistance: distance(position.takeProfit),
      };
      let filled: { positionId: number; price: number; at: number };
      try {
        filled = await this.broker.open(account.accountId, order);
      } catch (first) {
        if (!(first instanceof BrokerRefusal)) throw first;
        filled = await this.broker.open(account.accountId, order); // One retry, same id.
      }
      if (settings.stops === 'price') {
        const levels = copyStops('price', toLevels(position), filled.price, symbol.digits);
        await this.broker
          .amend(account.accountId, filled.positionId, levels.stopLoss, levels.takeProfit)
          .catch(() => undefined); // The distances already protect it.
      }
      await this.log({
        ...base,
        symbol: name,
        outcome: 'done',
        volume: sized.volume,
        lotSize: symbol.lotSize,
        price: filled.price,
        priceGap: round6(filled.price - position.entryPrice),
        latencyMs: Math.max(0, filled.at - position.openedAt),
      });
      return {
        accountId: account.accountId,
        positionId: filled.positionId,
        volume: sized.volume,
        entryPrice: filled.price,
      };
    } catch (error) {
      await this.log({
        ...base,
        symbol: name,
        outcome: 'failed',
        reason: error instanceof BrokerRefusal ? 'rejected' : 'brokerError',
        detail: detailOf(error),
      });
      return null;
    }
  }

  private async amended(
    settings: CopierSettings,
    positionId: number,
    stopLoss: number | null,
    takeProfit: number | null,
  ): Promise<void> {
    const position = this.master.get(positionId);
    const link = (await this.store.links()).find((l) => l.masterPositionId === positionId);
    if (!position || !link) return;
    const updated = { ...position, stopLoss, takeProfit };
    this.master.set(positionId, updated);
    const accounts = new Map(this.store.accounts().map((a) => [a.accountId, a]));
    await Promise.all(
      link.copies.map(async (copy) => {
        const base = {
          action: 'amend' as const,
          masterPositionId: positionId,
          accountId: copy.accountId,
          side: position.side,
        };
        const account = accounts.get(copy.accountId);
        const name = account ? copySymbolName(account, position.symbol) : position.symbol;
        try {
          const spec = await this.broker.symbol(copy.accountId, name);
          const levels = copyStops(
            settings.stops,
            toLevels(updated),
            copy.entryPrice,
            spec?.digits ?? 5,
          );
          if (link.dryRun || copy.positionId === DRY_POSITION) {
            await this.log({ ...base, symbol: name, outcome: 'dryRun', detail: levelText(levels) });
            return;
          }
          await this.broker.amend(
            copy.accountId,
            copy.positionId,
            levels.stopLoss,
            levels.takeProfit,
          );
          await this.log({ ...base, symbol: name, outcome: 'done', detail: levelText(levels) });
        } catch (error) {
          await this.log({
            ...base,
            symbol: name,
            outcome: 'failed',
            reason: error instanceof BrokerRefusal ? 'rejected' : 'brokerError',
            detail: detailOf(error),
          });
        }
      }),
    );
    await this.store.saveLink({ ...link, stopLoss, takeProfit });
  }

  private async closed(positionId: number, closedVolume: number, volumeBefore: number) {
    const link = (await this.store.links()).find((l) => l.masterPositionId === positionId);
    const position = this.master.get(positionId);
    if (!link) {
      this.master.delete(positionId);
      return;
    }
    const full = closedVolume >= volumeBefore;
    const accounts = new Map(this.store.accounts().map((a) => [a.accountId, a]));
    const copies = await Promise.all(
      link.copies.map(async (copy) => {
        const account = accounts.get(copy.accountId);
        const name = account ? copySymbolName(account, link.symbol) : link.symbol;
        const base = {
          action: 'close' as const,
          masterPositionId: positionId,
          accountId: copy.accountId,
          symbol: name,
          side: link.side,
        };
        try {
          const spec = await this.broker.symbol(copy.accountId, name);
          const volume = full
            ? copy.volume
            : closeVolume(closedVolume, volumeBefore, copy.volume, {
                minVolume: spec?.minVolume ?? 0,
                stepVolume: spec?.stepVolume ?? 1,
              });
          if (link.dryRun || copy.positionId === DRY_POSITION) {
            await this.log({ ...base, outcome: 'dryRun', volume, lotSize: spec?.lotSize ?? null });
          } else {
            await this.broker.close(copy.accountId, copy.positionId, volume);
            await this.log({ ...base, outcome: 'done', volume, lotSize: spec?.lotSize ?? null });
          }
          return { ...copy, volume: copy.volume - volume };
        } catch (error) {
          await this.log({
            ...base,
            outcome: 'failed',
            reason: error instanceof BrokerRefusal ? 'rejected' : 'brokerError',
            detail: detailOf(error),
          });
          return copy; // Still open: a later reconcile or the superadmin closes it.
        }
      }),
    );
    const left = copies.filter((c) => c.volume > 0);
    const masterLeft = volumeBefore - closedVolume;
    if (masterLeft <= 0 && left.length === 0) {
      this.master.delete(positionId);
      await this.store.deleteLink(positionId);
      return;
    }
    if (position) this.master.set(positionId, { ...position, volume: Math.max(0, masterLeft) });
    await this.store.saveLink({ ...link, volume: Math.max(0, masterLeft), copies: left });
  }

  /**
   * "Cerrar todo" (the superadmin typed CERRAR): closes every bot copy on every account and
   * forgets the links. The master is left alone.
   */
  async closeAll(by: string): Promise<void> {
    for (const link of await this.store.links()) {
      for (const copy of link.copies) {
        if (link.dryRun || copy.positionId === DRY_POSITION) continue;
        try {
          await this.broker.close(copy.accountId, copy.positionId, copy.volume);
          await this.log({
            action: 'closeAll',
            masterPositionId: link.masterPositionId,
            accountId: copy.accountId,
            symbol: link.symbol,
            side: link.side,
            volume: copy.volume,
            detail: by,
          });
        } catch (error) {
          await this.log({
            action: 'closeAll',
            outcome: 'failed',
            masterPositionId: link.masterPositionId,
            accountId: copy.accountId,
            reason: error instanceof BrokerRefusal ? 'rejected' : 'brokerError',
            detail: detailOf(error),
          });
        }
      }
      await this.store.deleteLink(link.masterPositionId);
      this.master.delete(link.masterPositionId);
    }
  }

  /** "Desvincular": the copies stay open and are handled by hand from now on. */
  async unlinkAll(by: string): Promise<void> {
    for (const link of await this.store.links()) {
      await this.store.deleteLink(link.masterPositionId);
      this.master.delete(link.masterPositionId);
    }
    await this.log({ action: 'engine', detail: `unlinked by ${by}` });
  }

  /**
   * After a reconnect or a restart: copies of master positions that closed while away are closed
   * (the master closed them), stops that drifted are put back. Entries missed while away are
   * never opened late.
   */
  async reconcile(masterOpen: MasterPosition[]): Promise<void> {
    const settings = this.store.settings();
    if (!settings || settings.mode === 'off') return;
    const open = new Map(masterOpen.map((p) => [p.positionId, p]));
    for (const link of await this.store.links()) {
      const now = open.get(link.masterPositionId);
      if (!now) {
        await this.log({
          action: 'reconcile',
          masterPositionId: link.masterPositionId,
          detail: 'master closed while away',
        });
        await this.closed(link.masterPositionId, link.volume, link.volume);
        continue;
      }
      this.master.set(now.positionId, { ...now });
      if (now.stopLoss !== link.stopLoss || now.takeProfit !== link.takeProfit) {
        await this.amended(settings, now.positionId, now.stopLoss, now.takeProfit);
      }
      if (now.volume < link.volume) {
        // Part of the master closed while away: close the same share of each copy.
        await this.closed(now.positionId, link.volume - now.volume, link.volume);
      }
    }
  }
}

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;
const toLevels = (p: Pick<MasterPosition, 'entryPrice' | 'stopLoss' | 'takeProfit'>) => ({
  entry: p.entryPrice,
  stopLoss: p.stopLoss,
  takeProfit: p.takeProfit,
});
const levelText = (l: { stopLoss: number | null; takeProfit: number | null }) =>
  `SL ${l.stopLoss ?? '-'} TP ${l.takeProfit ?? '-'}`;
