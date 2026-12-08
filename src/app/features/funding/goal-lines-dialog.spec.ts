import { TestBed } from '@angular/core/testing';
import { FundingService } from './funding.service';
import { GoalLinesDialog, goalIssue, parseGoals } from './goal-lines-dialog';
import { fakeFundingService, fundingAccount } from './testing';

describe('GoalLinesDialog', () => {
  it('checks the goal lines before saving them', () => {
    const ids = ['s1'];
    const draft = { id: 'x', label: 'Meta', kind: 'pct' as const, value: '5', sourceId: '' };
    expect(goalIssue(draft, ids)).toBeNull();
    expect(goalIssue({ ...draft, label: ' ' }, ids)).toBe('label');
    expect(goalIssue({ ...draft, value: '0' }, ids)).toBe('value');
    expect(goalIssue({ ...draft, kind: 'investor', sourceId: 'gone' }, ids)).toBe('source');
    expect(parseGoals([{ ...draft, value: '' }], ids)).toBeNull();
    expect(parseGoals([draft], ids)).toEqual([{ id: 'x', label: 'Meta', kind: 'pct', value: 5 }]);
  });

  it('offers only a monthly % or a balance without investors', async () => {
    const service = fakeFundingService();
    TestBed.configureTestingModule({
      imports: [GoalLinesDialog],
      providers: [{ provide: FundingService, useValue: service }],
    });
    const fixture = TestBed.createComponent(GoalLinesDialog);
    await fixture.whenStable();
    fixture.componentInstance.open(fundingAccount(), 10000);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const options = [...el.querySelectorAll('.goal select option')].map((o) => o.textContent);
    expect(options).toEqual(['Rendimiento mensual (%)', 'Saldo objetivo']);
    // Saving with an empty line shows what is missing instead.
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    expect(el.querySelector('.goal .error')?.textContent).toContain('Ponle un nombre');
    expect(service.saveGoalLines).not.toHaveBeenCalled();
  });
});
