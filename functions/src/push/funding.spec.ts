import { describe, expect, it } from 'vitest';
import { type FundingForPush, fundingNotices } from './funding.js';

const link = { uid: 'u1', accountId: 'acc1' };
const daily = (account: FundingForPush, yesterday: string) =>
  fundingNotices(account, link, yesterday).find((n) => n.topic === 'fundingDaily');
const goals = (account: FundingForPush, yesterday: string) =>
  fundingNotices(account, link, yesterday).filter((n) => n.topic === 'fundingGoals');

describe('fundingNotices: the daily close', () => {
  const account: FundingForPush = {
    name: 'FTMO 10k',
    size: 10000,
    dailyLossPct: 5,
    days: {
      '2026-12-12': { balance: 10100 },
      '2026-12-14': { balance: 10150.5 },
    },
  };

  it("tells how yesterday closed against the day before, in the device's language", () => {
    const notice = daily(account, '2026-12-14')!;
    expect(notice.bell).toBeUndefined();
    const es = notice.message('es');
    expect(es.title).toBe('FTMO 10k: cierre del día');
    expect(es.body).toContain('10.150,50 USD');
    expect(es.body).toContain('+50,50');
    expect(es.url).toBe('/academy/funding/u1/acc1');
    expect(es.tag).toBe('funding-acc1');
    expect(notice.message('en').body).toContain('10,150.50 USD (+50.50, +0.50 %)');
  });

  it('stays quiet when yesterday has no close or nothing moved', () => {
    expect(daily(account, '2026-12-13')).toBeUndefined();
    expect(
      daily({ size: 100, days: { '2026-12-14': { balance: 100 } } }, '2026-12-14'),
    ).toBeUndefined();
  });

  it('leaves deposits out of the result and warns past the daily loss limit', () => {
    const moved = daily(
      { size: 1000, days: { '2026-12-14': { balance: 1500, deposit: 500 } } },
      '2026-12-14',
    )!;
    expect(moved.message('es').body).toContain('(0,00, 0,00 %)');
    expect(moved.message('es').body).toContain('depósitos o retiros');

    const loss = daily(
      { firm: 'Acme', size: 10000, dailyLossPct: 5, days: { '2026-12-14': { balance: 9400 } } },
      '2026-12-14',
    )!;
    expect(loss.message('es').title).toBe('Acme: cierre del día');
    expect(loss.message('es').body).toContain('−600,00');
    expect(loss.message('es').body).toContain('límite de pérdida diaria');
  });

  it('tells nothing about accounts that are no longer active', () => {
    expect(fundingNotices({ ...account, status: 'passed' }, link, '2026-12-14')).toEqual([]);
  });
});

describe('fundingNotices: goals and limits', () => {
  it('tells the profit target once per account, in the bell too', () => {
    const [target] = goals(
      {
        name: 'FTMO',
        size: 10000,
        profitTargetPct: 10,
        days: { '2026-12-14': { balance: 11000 } },
      },
      '2026-12-14',
    );
    expect(target.bell).toMatchObject({
      id: 'fundingTarget_acc1',
      type: 'fundingTarget',
      kind: 'funding',
      refId: 'acc1',
      title: 'FTMO',
    });
    expect(target.message('es').title).toBe('FTMO llegó al objetivo de ganancia');
    expect(target.message('es').body).toContain('11.000,00 USD');
  });

  it("tells the month's goal once a month, from the balance the month started with", () => {
    const account: FundingForPush = {
      name: 'Cuenta',
      size: 10000,
      monthlyGoalPct: 2,
      days: {
        '2026-11-30': { balance: 10500 },
        '2026-12-10': { balance: 10600 },
        '2026-12-14': { balance: 10720 },
      },
    };
    const [month] = goals(account, '2026-12-14');
    expect(month.bell?.id).toBe('fundingMonth_acc1_2026-12');
    expect(month.message('es').body).toBe('Lleva 220,00 USD este mes; la meta era 210,00 USD.');
    expect(goals({ ...account, monthlyGoalPct: 3 }, '2026-12-14')).toEqual([]);
  });

  it("counts last month's cushion toward the month's goal", () => {
    const account: FundingForPush = {
      name: 'Cuenta',
      size: 2000,
      startDate: '2026-12-01',
      monthlyGoalPct: 10,
      days: { '2026-12-31': { balance: 2200 }, '2027-01-14': { balance: 2330 } },
    };
    // January: +$130 of its own and $200 from December's cushion against a $220 goal.
    const [month] = goals(account, '2027-01-14');
    expect(month.bell?.id).toBe('fundingMonth_acc1_2027-01');
    expect(month.message('es').body).toBe(
      'Lleva 130,00 USD este mes y 200,00 USD del colchón; la meta era 220,00 USD.',
    );
    expect(goals({ ...account, cushionUse: { '2027-01': false } }, '2027-01-14')).toEqual([]);
  });

  it('tells a day past the daily loss limit once for that day', () => {
    const notices = goals(
      { name: 'A', size: 10000, dailyLossPct: 5, days: { '2026-12-14': { balance: 9400 } } },
      '2026-12-14',
    );
    expect(notices.map((n) => n.bell?.id)).toEqual(['fundingDailyLoss_acc1_2026-12-14']);
    expect(notices[0].message('en').body).toBe(
      'Dec 14 closed at −600.00 USD; the limit is 500.00 USD.',
    );
  });

  it('tells the max drawdown, static from the size or trailing from the peak', () => {
    const base: FundingForPush = {
      name: 'A',
      size: 10000,
      maxDrawdownPct: 10,
      days: {
        '2026-12-10': { balance: 10400 },
        '2026-12-11': { balance: 9500 },
      },
    };
    expect(goals(base, '2026-12-11')).toEqual([]);
    const [trailing] = goals({ ...base, drawdownMode: 'trailing' }, '2026-12-11');
    // Trailing floors stop at the starting balance: min(10400 - 1000, 10000) = 9400 < 9500.
    expect(trailing).toBeUndefined();
    const [breached] = goals(
      {
        ...base,
        drawdownMode: 'trailing',
        days: { ...base.days, '2026-12-12': { balance: 9300 } },
      },
      '2026-12-12',
    );
    expect(breached.bell?.id).toBe('fundingDrawdown_acc1');
    expect(breached.message('es').body).toBe(
      'El saldo está en 9.300,00 USD, por debajo del mínimo de 9.400,00 USD.',
    );
  });
});
