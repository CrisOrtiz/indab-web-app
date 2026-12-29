import { Injectable, inject } from '@angular/core';
import {
  collection,
  collectionGroup,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  where,
} from 'firebase/firestore';
import { AuthService } from '../../core/auth/auth.service';
import { CLOUD_FUNCTIONS, FIRESTORE } from '../../core/firebase/firebase.providers';
import { FirestoreReads } from '../../core/firebase/firestore-reads';
import {
  FundingAccount,
  FundingAccountInput,
  FundingDay,
  DEPOSIT_MOVES,
  INVESTOR_MOVES,
  FundingGoalLine,
  MAX_DAY_MOVES,
  MAX_FUNDING_ACCOUNTS,
  MAX_FUNDING_NOTE,
  MAX_FUNDING_SHARES,
  MAX_GOAL_LABEL,
  MAX_GOAL_LINES,
  MentorChoice,
  MOVE_TYPES,
} from '../../core/models/funding';

/** How many shared accounts the staff list reads at once. */
export const STAFF_ACCOUNTS_LIMIT = 200;

const accountsOf = (uid: string) => `users/${uid}/fundingAccounts`;

/** A day as stored: zero amounts and empty notes left out, numbers rounded to cents. */
export function cleanDay(day: FundingDay): FundingDay {
  const cents = (n: number) => Math.round(n * 100) / 100;
  const clean: FundingDay = { balance: cents(day.balance) };
  if (day.deposit && day.deposit > 0) clean.deposit = cents(day.deposit);
  if (day.withdrawal && day.withdrawal > 0) clean.withdrawal = cents(day.withdrawal);
  const note = day.note?.trim().slice(0, MAX_FUNDING_NOTE);
  if (note) clean.note = note;
  const moves = (day.moves ?? [])
    .filter((m) => MOVE_TYPES.includes(m.type) && Number.isFinite(m.amount) && m.amount > 0)
    .slice(0, MAX_DAY_MOVES)
    .map((m) => ({
      type: m.type,
      amount: cents(m.amount),
      ...(INVESTOR_MOVES.includes(m.type) && m.sourceId ? { sourceId: m.sourceId } : {}),
      ...(m.opening && DEPOSIT_MOVES.includes(m.type) ? { opening: true as const } : {}),
    }));
  if (moves.length) clean.moves = moves;
  // The cTrader sync's trade summary and cash flows stay when the owner fixes the day.
  if (day.trades && typeof day.trades === 'object') clean.trades = day.trades;
  if (Array.isArray(day.flows) && day.flows.length) clean.flows = day.flows;
  return clean;
}

/**
 * Funded accounts in `users/{uid}/fundingAccounts`. Reads are one-off (no listeners): each
 * account is a single document with its days, so a page costs one read per account.
 */
@Injectable({ providedIn: 'root' })
export class FundingService {
  private readonly firestore = inject(FIRESTORE);
  private readonly auth = inject(AuthService);
  private readonly functions = inject(CLOUD_FUNCTIONS);
  /** Page reads never wait forever (a stuck connection is restarted, then they fail). */
  private readonly reads = inject(FirestoreReads);

  private toAccount(id: string, ownerId: string, data: object): FundingAccount {
    const fields = data as Partial<FundingAccount>;
    return { ...fields, days: fields.days ?? {}, id, ownerId } as FundingAccount;
  }

  /** The user's accounts, active first, then by name. */
  async mine(uid: string): Promise<FundingAccount[]> {
    const snapshot = await this.reads.read(() =>
      getDocs(query(collection(this.firestore, accountsOf(uid)), limit(MAX_FUNDING_ACCOUNTS))),
    );
    return byPosition(sortAccounts(snapshot.docs.map((d) => this.toAccount(d.id, uid, d.data()))));
  }

  /** Saves the order the owner dragged the cards into: one write per account that moved. */
  async reorder(accounts: FundingAccount[]): Promise<void> {
    const uid = this.auth.user()?.uid;
    if (!uid) throw new Error('Not signed in');
    const moved = accounts.filter((a, i) => a.position !== i);
    if (!moved.length) return;
    const batch = writeBatch(this.firestore);
    for (const a of moved) {
      batch.update(doc(this.firestore, accountsOf(uid), a.id), {
        position: accounts.indexOf(a),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  }

  async get(ownerId: string, id: string): Promise<FundingAccount | null> {
    const snapshot = await this.reads.read(() =>
      getDoc(doc(this.firestore, accountsOf(ownerId), id)),
    );
    return snapshot.exists() ? this.toAccount(snapshot.id, ownerId, snapshot.data()) : null;
  }

  /** Accounts their owners shared with the signed-in mentor or admin. */
  async shared(): Promise<FundingAccount[]> {
    const uid = this.auth.user()?.uid;
    if (!uid) return [];
    const group = collectionGroup(this.firestore, 'fundingAccounts');
    const shared = query(
      group,
      where('sharedWith', 'array-contains', uid),
      limit(STAFF_ACCOUNTS_LIMIT),
    );
    const snapshot = await this.reads.read(() => getDocs(shared));
    return sortAccounts(
      snapshot.docs.map((d) => {
        const data = d.data() as FundingAccount;
        return this.toAccount(d.id, data.ownerId, data);
      }),
    );
  }

  /** Creates an account (no id) or saves its settings; days are kept. Returns its id. */
  async save(input: FundingAccountInput, id?: string): Promise<string> {
    const user = this.auth.user();
    if (!user) throw new Error('Not signed in');
    const ownerName = (this.auth.profile()?.displayName || user.email || '').slice(0, 80);
    const fields = {
      ...input,
      name: input.name.trim().slice(0, 60),
      firm: input.firm.trim().slice(0, 60),
      ownerId: user.uid,
      ownerName,
      updatedAt: serverTimestamp(),
    };
    if (id) {
      await updateDoc(doc(this.firestore, accountsOf(user.uid), id), fields);
      return id;
    }
    const ref = doc(collection(this.firestore, accountsOf(user.uid)));
    await setDoc(ref, { ...fields, days: {}, createdAt: serverTimestamp() });
    return ref.id;
  }

  /** Mentors and admins the user can share an account with (their own mentors first). */
  async mentorChoices(): Promise<MentorChoice[]> {
    const result = await this.functions.call<undefined, { mentors: MentorChoice[] }>(
      'fundingMentors',
    );
    return result.mentors;
  }

  /** Shares an account with exactly these people (none = private). */
  async share(accountId: string, people: Pick<MentorChoice, 'uid' | 'name'>[]): Promise<void> {
    const list = people.slice(0, MAX_FUNDING_SHARES);
    await this.updateDays(accountId, {
      sharedWith: list.map((p) => p.uid),
      sharedNames: Object.fromEntries(list.map((p) => [p.uid, p.name.slice(0, 80)])),
      visibleToMentors: deleteField(),
    });
  }

  /** Replaces the account's goal lines (none removes them all). */
  saveGoalLines(accountId: string, lines: FundingGoalLine[]): Promise<void> {
    return this.updateDays(accountId, {
      goalLines: lines.slice(0, MAX_GOAL_LINES).map((line) => ({
        id: line.id,
        label: line.label.trim().slice(0, MAX_GOAL_LABEL),
        kind: line.kind,
        value: line.value,
        ...(line.kind === 'investor' && line.sourceId ? { sourceId: line.sourceId } : {}),
      })),
    });
  }

  /** Counts the account in the month's summed goal (the default) or leaves it out. */
  setInMonthGoal(accountId: string, included: boolean): Promise<void> {
    return this.updateDays(accountId, { inMonthGoal: included ? deleteField() : false });
  }

  /** Shows the account on the live total card (the default) or hides it there. */
  setInLiveTotal(accountId: string, included: boolean): Promise<void> {
    return this.updateDays(accountId, { inLiveTotal: included ? deleteField() : false });
  }

  /** Records (or replaces) the close of one day. */
  saveDay(accountId: string, date: string, day: FundingDay): Promise<void> {
    return this.updateDays(accountId, { [`days.${date}`]: cleanDay(day) });
  }

  deleteDay(accountId: string, date: string): Promise<void> {
    return this.updateDays(accountId, { [`days.${date}`]: deleteField() });
  }

  remove(accountId: string): Promise<void> {
    const uid = this.auth.user()?.uid;
    if (!uid) throw new Error('Not signed in');
    return deleteDoc(doc(this.firestore, accountsOf(uid), accountId));
  }

  private updateDays(accountId: string, change: Record<string, unknown>): Promise<void> {
    const uid = this.auth.user()?.uid;
    if (!uid) throw new Error('Not signed in');
    return updateDoc(doc(this.firestore, accountsOf(uid), accountId), {
      ...change,
      updatedAt: serverTimestamp(),
    });
  }
}

/** The owner's own order first (`position`), then the rest as they came. */
export function byPosition(list: FundingAccount[]): FundingAccount[] {
  const at = (a: FundingAccount) => a.position ?? Number.MAX_SAFE_INTEGER;
  return [...list].sort((a, b) => at(a) - at(b));
}

const STATUS_ORDER = { active: 0, passed: 1, closed: 2, failed: 3 } as const;

export function sortAccounts(list: FundingAccount[]): FundingAccount[] {
  return [...list].sort(
    (a, b) =>
      STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
      a.ownerName.localeCompare(b.ownerName) ||
      a.name.localeCompare(b.name),
  );
}
