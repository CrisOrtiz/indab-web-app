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
  where,
} from 'firebase/firestore';
import { AuthService } from '../../core/auth/auth.service';
import { FIRESTORE } from '../../core/firebase/firebase.providers';
import {
  FundingAccount,
  FundingAccountInput,
  FundingDay,
  MAX_FUNDING_ACCOUNTS,
  MAX_FUNDING_NOTE,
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

  private toAccount(id: string, ownerId: string, data: object): FundingAccount {
    const fields = data as Partial<FundingAccount>;
    return { ...fields, days: fields.days ?? {}, id, ownerId } as FundingAccount;
  }

  /** The user's accounts, active first, then by name. */
  async mine(uid: string): Promise<FundingAccount[]> {
    const snapshot = await getDocs(
      query(collection(this.firestore, accountsOf(uid)), limit(MAX_FUNDING_ACCOUNTS)),
    );
    return sortAccounts(snapshot.docs.map((d) => this.toAccount(d.id, uid, d.data())));
  }

  async get(ownerId: string, id: string): Promise<FundingAccount | null> {
    const snapshot = await getDoc(doc(this.firestore, accountsOf(ownerId), id));
    return snapshot.exists() ? this.toAccount(snapshot.id, ownerId, snapshot.data()) : null;
  }

  /** Accounts staff may see: all of them for admins, the shared ones for trainers. */
  async shared(): Promise<FundingAccount[]> {
    const group = collectionGroup(this.firestore, 'fundingAccounts');
    const snapshot = await getDocs(
      this.auth.isAdmin()
        ? query(group, limit(STAFF_ACCOUNTS_LIMIT))
        : query(group, where('visibleToMentors', '==', true), limit(STAFF_ACCOUNTS_LIMIT)),
    );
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

const STATUS_ORDER = { active: 0, passed: 1, closed: 2, failed: 3 } as const;

export function sortAccounts(list: FundingAccount[]): FundingAccount[] {
  return [...list].sort(
    (a, b) =>
      STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
      a.ownerName.localeCompare(b.ownerName) ||
      a.name.localeCompare(b.name),
  );
}
