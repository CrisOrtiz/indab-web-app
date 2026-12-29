import { type Firestore, Timestamp } from 'firebase-admin/firestore';
import type { CopierStore } from './engine.js';
import {
  type CopierLogEntry,
  type CopierSettings,
  type CopyAccountConfig,
  type CopyLink,
  COPIER_MODES,
  DEFAULT_SETTINGS,
  LOG_DAYS,
  LOT_RULE_KINDS,
  type LotRule,
  STOPS_MODES,
} from './types.js';

/** Firestore paths of the INDAB Bot (rules: superadmin reads, only the server writes the rest). */
export const COPIER_PATHS = {
  settings: 'copier/settings',
  status: 'copier/status',
  accounts: 'copierAccounts',
  links: 'copierLinks',
  log: 'copierLog',
  commands: 'copierCommands',
} as const;

const DAY_MS = 86_400_000;
const ms = (value: unknown): number | null =>
  value instanceof Timestamp ? value.toMillis() : typeof value === 'number' ? value : null;
const finite = (value: unknown, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

/** Reads the stored settings, falling back to `off` for anything unknown (never trades by accident). */
export function readSettings(data: Record<string, unknown> | undefined): CopierSettings | null {
  if (!data || typeof data['ownerUid'] !== 'string') return null;
  const mode = (COPIER_MODES as readonly unknown[]).includes(data['mode'])
    ? (data['mode'] as CopierSettings['mode'])
    : 'off';
  const master = data['masterAccountId'];
  return {
    ...DEFAULT_SETTINGS,
    mode,
    paused: data['paused'] === true,
    masterAccountId: typeof master === 'number' && master > 0 ? master : null,
    ownerUid: data['ownerUid'],
    stops: (STOPS_MODES as readonly unknown[]).includes(data['stops'])
      ? (data['stops'] as CopierSettings['stops'])
      : 'distance',
    maxEntryDelaySec: finite(data['maxEntryDelaySec'], DEFAULT_SETTINGS.maxEntryDelaySec),
  };
}

function readRule(value: unknown): LotRule {
  const rule = (value ?? {}) as Record<string, unknown>;
  const kind = (LOT_RULE_KINDS as readonly unknown[]).includes(rule['kind'])
    ? (rule['kind'] as LotRule['kind'])
    : 'balance';
  switch (kind) {
    case 'multiplier':
      return { kind, factor: finite(rule['factor'], 1) };
    case 'fixed':
      return { kind, lots: finite(rule['lots'], 0.01) };
    case 'risk':
      return { kind, percent: finite(rule['percent'], 0.5) };
    default:
      return { kind: 'balance' };
  }
}

/** A copy account from its document; a broken one comes back inactive. */
export function readAccount(id: string, data: Record<string, unknown>): CopyAccountConfig | null {
  const accountId = Number(id);
  if (!Number.isSafeInteger(accountId) || accountId <= 0) return null;
  const symbols: Record<string, string> = {};
  const raw = data['symbols'];
  if (raw && typeof raw === 'object') {
    for (const [k, v] of Object.entries(raw)) if (typeof v === 'string' && v) symbols[k] = v;
  }
  return {
    accountId,
    label: typeof data['label'] === 'string' ? data['label'] : id,
    isLive: data['isLive'] === true,
    active: data['active'] === true,
    rule: readRule(data['rule']),
    maxLots: finite(data['maxLots'], 0),
    maxPositions: finite(data['maxPositions'], 0),
    dailyLossPercent: finite(data['dailyLossPercent'], 0),
    rulesCheckedAt: ms(data['rulesCheckedAt']),
    rulesCheckedBy: typeof data['rulesCheckedBy'] === 'string' ? data['rulesCheckedBy'] : null,
    symbols,
  };
}

/**
 * The engine's store on Firestore (Admin SDK, on the always-on server). Settings and accounts are
 * followed live, so a pause or a change on the page reaches the engine within a second.
 */
export class FirestoreCopierStore implements CopierStore {
  private current: CopierSettings | null = null;
  private list: CopyAccountConfig[] = [];
  private readonly stops: (() => void)[] = [];

  constructor(
    private readonly db: Firestore,
    private readonly now: () => number = Date.now,
  ) {}

  /** Starts following settings and accounts; resolves once both arrived. */
  listen(): Promise<void> {
    let settingsReady: () => void;
    let accountsReady: () => void;
    const ready = Promise.all([
      new Promise<void>((r) => (settingsReady = r)),
      new Promise<void>((r) => (accountsReady = r)),
    ]);
    this.stops.push(
      this.db.doc(COPIER_PATHS.settings).onSnapshot((snap) => {
        this.current = readSettings(snap.data());
        settingsReady();
      }),
      this.db.collection(COPIER_PATHS.accounts).onSnapshot((snap) => {
        this.list = snap.docs
          .map((d) => readAccount(d.id, d.data()))
          .filter((a): a is CopyAccountConfig => a != null);
        accountsReady();
      }),
    );
    return ready.then(() => undefined);
  }

  stop(): void {
    for (const stop of this.stops.splice(0)) stop();
  }

  settings(): CopierSettings | null {
    return this.current;
  }

  accounts(): CopyAccountConfig[] {
    return this.list;
  }

  async links(): Promise<CopyLink[]> {
    const snap = await this.db.collection(COPIER_PATHS.links).get();
    return snap.docs.map((d) => d.data() as CopyLink);
  }

  async saveLink(link: CopyLink): Promise<void> {
    await this.db.doc(`${COPIER_PATHS.links}/${link.masterPositionId}`).set(link);
  }

  async deleteLink(masterPositionId: number): Promise<void> {
    await this.db.doc(`${COPIER_PATHS.links}/${masterPositionId}`).delete();
  }

  async log(entry: CopierLogEntry): Promise<void> {
    await this.db.collection(COPIER_PATHS.log).add({
      ...entry,
      expireAt: Timestamp.fromMillis(this.now() + LOG_DAYS * DAY_MS),
    });
  }

  /** The heartbeat the page and the watchdog read (every 30 s). */
  async beat(state: 'online' | 'stopped', detail: string | null = null): Promise<void> {
    await this.db.doc(COPIER_PATHS.status).set({
      state,
      beatAt: Timestamp.fromMillis(this.now()),
      detail,
    });
  }
}
