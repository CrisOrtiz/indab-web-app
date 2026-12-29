import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FundingAccount } from '../../core/models/funding';
import { GoalAccountChange, GoalAccountsMenu } from './goal-accounts-menu';
import { fundingAccount } from './testing';

@Component({
  imports: [GoalAccountsMenu],
  template: `<app-goal-accounts-menu [accounts]="accounts()" (changed)="changes.push($event)" />`,
})
class Host {
  readonly accounts = signal<FundingAccount[]>([
    fundingAccount(),
    fundingAccount({ id: 'demo', name: 'Demo', firm: '', inMonthGoal: false }),
  ]);
  readonly changes: GoalAccountChange[] = [];
}

describe('GoalAccountsMenu', () => {
  const render = () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  };

  it('lists the accounts ticked as they count and emits each change', () => {
    const { fixture, el } = render();
    const trigger = el.querySelector<HTMLButtonElement>('.trigger')!;
    expect(trigger.getAttribute('aria-label')).toBe('Cuentas en la meta');
    expect(el.querySelector('.panel')).toBeNull();
    trigger.click();
    fixture.detectChanges();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    const boxes = el.querySelectorAll<HTMLInputElement>('input');
    expect([...boxes].map((b) => b.checked)).toEqual([true, false]);
    expect(el.textContent).toContain('FTMO 10K');
    boxes[1].checked = true;
    boxes[1].dispatchEvent(new Event('change'));
    expect(fixture.componentInstance.changes).toEqual([{ id: 'demo', included: true }]);
  });

  it('closes on a click outside and on Escape', () => {
    const { fixture, el } = render();
    el.querySelector<HTMLButtonElement>('.trigger')!.click();
    fixture.detectChanges();
    document.body.click();
    fixture.detectChanges();
    expect(el.querySelector('.panel')).toBeNull();
    el.querySelector<HTMLButtonElement>('.trigger')!.click();
    fixture.detectChanges();
    el.querySelector('app-goal-accounts-menu')!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape' }),
    );
    fixture.detectChanges();
    expect(el.querySelector('.panel')).toBeNull();
  });

  it('ticks the live card field with its own title when asked', () => {
    @Component({
      imports: [GoalAccountsMenu],
      template: `<app-goal-accounts-menu field="inLiveTotal" [accounts]="accounts" />`,
    })
    class LiveHost {
      readonly accounts = [
        fundingAccount({ inMonthGoal: false }),
        fundingAccount({ id: 'demo', name: 'Demo', inLiveTotal: false }),
      ];
    }
    const fixture = TestBed.createComponent(LiveHost);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const trigger = el.querySelector<HTMLButtonElement>('.trigger')!;
    expect(trigger.getAttribute('aria-label')).toBe('Cuentas que se ven aquí');
    expect(el.querySelector('app-goal-accounts-menu')!.classList).toContain('on-panel');
    trigger.click();
    fixture.detectChanges();
    const boxes = el.querySelectorAll<HTMLInputElement>('input');
    expect([...boxes].map((b) => b.checked)).toEqual([true, false]);
  });
});
