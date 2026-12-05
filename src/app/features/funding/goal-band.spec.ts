import { TestBed } from '@angular/core/testing';
import { GoalBand } from './goal-band';

describe('GoalBand', () => {
  const render = async (ratio: number, daysLeft = 5) => {
    TestBed.configureTestingModule({ imports: [GoalBand] });
    const fixture = TestBed.createComponent(GoalBand);
    fixture.componentRef.setInput('ratio', ratio);
    fixture.componentRef.setInput('eyebrow', 'Meta de diciembre');
    fixture.componentRef.setInput('remaining', 650);
    fixture.componentRef.setInput('perDay', 130);
    fixture.componentRef.setInput('daysLeft', daysLeft);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  };

  it('shows what is left and how much per trading day', async () => {
    const el = await render(0.38);
    expect(el.textContent).toContain('38%');
    expect(el.textContent).toContain('Te falta $650.00');
    expect(el.textContent).toContain('$130.00 por día en 5 días hábiles');
    const fill = el.querySelector('circle.fill')!;
    expect(Number(fill.getAttribute('stroke-dashoffset'))).toBeGreaterThan(0);
  });

  it('says when no trading days are left, and celebrates a reached goal', async () => {
    expect((await render(0.5, 0)).textContent).toContain('Ya no quedan días hábiles');
    TestBed.resetTestingModule();
    const el = await render(1.2);
    expect(el.textContent).toContain('¡Meta del mes cumplida!');
    expect(el.textContent).toContain('120%');
    expect(el.classList).toContain('reached');
    expect(el.querySelector('circle.fill')?.getAttribute('stroke-dashoffset')).toBe('0');
  });
});
