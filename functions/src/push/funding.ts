import type { BellEntry, PushLang, PushMessage } from './send.js';
import { PUSH_TEXTS, number, shortDate, signed } from './texts.js';
import { type CarryAccount, cushionToGoal } from './carry.js';

/** What the notifications read from a funded account. */
export interface FundingForPush extends CarryAccount {
  name?: string;
  firm?: string;
  status?: string;
  size: number;
  monthlyGoalPct?: number | null;
  profitTargetPct?: number | null;
  dailyLossPct?: number | null;
  maxDrawdownPct?: number | null;
  drawdownMode?: 'static' | 'trailing';
}

/** Who the account belongs to, for its page. */
export interface FundingLink {
  uid: string;
  accountId: string;
}

/** A notice to send: its kind's checkbox, the words, and its bell entry when it has one. */
export interface FundingNotice {
  topic: 'fundingGoals' | 'fundingDaily';
  message: (lang: PushLang) => PushMessage;
  bell?: BellEntry;
}

interface DayResult {
  date: string;
  balance: number;
  pnl: number;
  base: number;
  moved: boolean;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Each day's result against the day before, as the account page works it out. */
function dayResults(account: FundingForPush): DayResult[] {
  const days = account.days ?? {};
  let previous = account.size;
  return Object.keys(days)
    .sort()
    .filter((date) => typeof days[date]?.balance === 'number')
    .map((date) => {
      const day = days[date];
      const deposit = day.deposit ?? 0;
      const withdrawal = day.withdrawal ?? 0;
      const result = {
        date,
        balance: day.balance,
        pnl: round2(day.balance - previous - deposit + withdrawal),
        base: previous + deposit,
        moved: deposit > 0 || withdrawal > 0,
      };
      previous = day.balance;
      return result;
    });
}

const nameOf = (account: FundingForPush) =>
  (account.name || account.firm || '').trim().slice(0, 40) || 'Fondeo';

/**
 * What to tell after the morning sync of a funded account (Cris, 2026-12-15), about the days up
 * to `yesterday`: how that day closed (push only, when it moved), and in the bell too a goal
 * reached or a limit passed. Each goal or limit has an id, so it is told once (the month's goal
 * once a month, the daily loss once a day). Accounts no longer active get nothing.
 */
export function fundingNotices(
  account: FundingForPush,
  link: FundingLink,
  yesterday: string,
): FundingNotice[] {
  if (account.status && account.status !== 'active') return [];
  const results = dayResults(account).filter((r) => r.date <= yesterday);
  const last = results.at(-1);
  if (!last) return [];
  const name = nameOf(account);
  const url = `/academy/funding/${link.uid}/${link.accountId}`;
  const day = results.find((r) => r.date === yesterday);
  const notices: FundingNotice[] = [];
  const goal = (
    type: BellEntry['type'],
    key: string,
    detail: string,
    words: (lang: PushLang) => { title: string; body: string },
  ) =>
    notices.push({
      topic: 'fundingGoals',
      message: (lang) => ({ ...words(lang), url, tag: `${type}-${link.accountId}` }),
      bell: {
        id: `${type}_${key}`,
        type,
        kind: 'funding',
        refId: link.accountId,
        title: name,
        detail,
      },
    });

  const dailyLimit = account.dailyLossPct ? (account.size * account.dailyLossPct) / 100 : 0;
  const breachedDay = !!day && dailyLimit > 0 && -day.pnl >= dailyLimit;

  if (day && (day.pnl !== 0 || day.moved)) {
    const pct = day.base > 0 ? (day.pnl / day.base) * 100 : 0;
    notices.push({
      topic: 'fundingDaily',
      message: (lang) => {
        const t = PUSH_TEXTS[lang];
        return {
          title: t.fundingTitle(name),
          body: [
            t.fundingBody(
              shortDate(lang, yesterday),
              number(lang, day.balance),
              signed(lang, day.pnl),
              `${signed(lang, pct)} %`,
            ),
            day.moved ? t.fundingMoved : '',
            breachedDay ? t.fundingDailyLoss : '',
          ]
            .filter(Boolean)
            .join(' '),
          url,
          tag: `funding-${link.accountId}`,
        };
      },
    });
  }

  if (account.profitTargetPct) {
    const amount = (account.size * account.profitTargetPct) / 100;
    if (amount > 0 && last.balance - account.size >= amount) {
      goal('fundingTarget', link.accountId, `${round2(last.balance)}`, (lang) => ({
        title: PUSH_TEXTS[lang].target(name),
        body: PUSH_TEXTS[lang].targetBody(number(lang, last.balance)),
      }));
    }
  }

  if (account.monthlyGoalPct) {
    const month = yesterday.slice(0, 7);
    const before = results.filter((r) => r.date.slice(0, 7) < month).at(-1);
    const start = before ? before.balance : account.size;
    const pnl = round2(
      results.filter((r) => r.date.slice(0, 7) === month).reduce((sum, r) => sum + r.pnl, 0),
    );
    const target = round2((start * account.monthlyGoalPct) / 100);
    // The cushion brought from last month counts toward the goal too (Cris, 2026-12-26).
    const cushion = cushionToGoal(account, month);
    const progress = round2(pnl + cushion);
    if (target > 0 && progress >= target && last.date.slice(0, 7) === month) {
      goal('fundingMonth', `${link.accountId}_${month}`, month, (lang) => ({
        title: PUSH_TEXTS[lang].month(name),
        body:
          cushion > 0
            ? PUSH_TEXTS[lang].monthBodyCushion(
                number(lang, pnl),
                number(lang, cushion),
                number(lang, target),
              )
            : PUSH_TEXTS[lang].monthBody(number(lang, pnl), number(lang, target)),
      }));
    }
  }

  if (breachedDay && day) {
    goal('fundingDailyLoss', `${link.accountId}_${yesterday}`, yesterday, (lang) => ({
      title: PUSH_TEXTS[lang].dailyLoss(name),
      body: PUSH_TEXTS[lang].dailyLossBody(
        shortDate(lang, yesterday),
        signed(lang, day.pnl),
        number(lang, dailyLimit),
      ),
    }));
  }

  if (account.maxDrawdownPct) {
    const limit = (account.size * account.maxDrawdownPct) / 100;
    const peak = Math.max(account.size, ...results.map((r) => r.balance));
    // Trailing floors follow the peak but stop at the starting balance, as on the account page.
    const floor =
      account.drawdownMode === 'trailing'
        ? Math.min(peak - limit, account.size)
        : account.size - limit;
    if (limit > 0 && last.balance <= floor) {
      goal('fundingDrawdown', link.accountId, `${round2(floor)}`, (lang) => ({
        title: PUSH_TEXTS[lang].drawdown(name),
        body: PUSH_TEXTS[lang].drawdownBody(number(lang, last.balance), number(lang, floor)),
      }));
    }
  }
  return notices;
}
