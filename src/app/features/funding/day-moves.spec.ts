import { TestBed } from '@angular/core/testing';
import { DayMoves, MoveDraft } from './day-moves';

describe('DayMoves', () => {
  const render = (moves: MoveDraft[], investorMissing = false) => {
    TestBed.configureTestingModule({ imports: [DayMoves] });
    const fixture = TestBed.createComponent(DayMoves);
    fixture.componentRef.setInput('moves', moves);
    fixture.componentRef.setInput('sources', [
      { id: 's1', name: 'Luis', amount: 4000, mode: 'fixed', pct: 3 },
    ]);
    fixture.componentRef.setInput('choices', {
      deposits: ['own', 'contribution'],
      withdrawals: ['payout', 'cashout', 'profit', 'other'],
    });
    fixture.componentRef.setInput('investorMissing', investorMissing);
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement, host: fixture.componentInstance };
  };

  it('shows one card per move, with the investor only for investor moves', () => {
    const { el } = render([
      { type: 'payout', amount: '120', sourceId: 's1' },
      { type: 'profit', amount: '80', sourceId: '' },
    ]);
    const cards = el.querySelectorAll('.move');
    expect(cards).toHaveLength(2);
    expect(cards[0].textContent).toContain('Movimiento 1');
    expect(cards[0].querySelectorAll('select')).toHaveLength(2);
    expect(cards[1].querySelectorAll('select')).toHaveLength(1);
    expect(el.querySelector('.error')).toBeNull();
  });

  it('reports edits, additions and removals', () => {
    const { el, host } = render([{ type: 'other', amount: '', sourceId: '' }], true);
    const changed: unknown[] = [];
    host.changed.subscribe((e) => changed.push(e));
    let added = 0;
    host.added.subscribe(() => added++);
    let removed = -1;
    host.removed.subscribe((i) => (removed = i));
    const amount = el.querySelector<HTMLInputElement>('.move input')!;
    amount.value = '50';
    amount.dispatchEvent(new Event('input'));
    el.querySelector<HTMLButtonElement>('.add')!.click();
    el.querySelector<HTMLButtonElement>('.remove')!.click();
    expect(changed).toEqual([{ index: 0, key: 'amount', value: '50' }]);
    expect(added).toBe(1);
    expect(removed).toBe(0);
    expect(el.querySelector('.error')?.textContent).toContain('Elige el inversor');
  });
});
