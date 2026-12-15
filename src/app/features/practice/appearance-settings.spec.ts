import { TestBed } from '@angular/core/testing';
import { AppearanceSettings } from './appearance-settings';

describe('AppearanceSettings', () => {
  const render = async (background = '#ffffff') => {
    const fixture = TestBed.createComponent(AppearanceSettings);
    fixture.componentRef.setInput('appearance', { candleUp: '#00ff00' });
    fixture.componentRef.setInput('defaults', {
      candleUp: '#089981',
      candleDown: '#f23645',
      wickUp: '#089981',
      wickDown: '#f23645',
      background,
      alert: background === '#ffffff' ? '#000000' : '#ffffff',
    });
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  };

  it('edits colours, presets and the grid, and saves only on OK', async () => {
    const { fixture, el } = await render();
    const saved = vi.fn();
    fixture.componentInstance.saved.subscribe(saved);
    const colors = el.querySelectorAll<HTMLInputElement>('input[type="color"]');
    expect(colors[0].value).toBe('#00ff00');
    expect(colors[4].value).toBe('#ffffff');
    colors[4].value = '#000000';
    colors[4].dispatchEvent(new Event('input'));
    el.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
    expect(saved).not.toHaveBeenCalled();
    [...el.querySelectorAll<HTMLButtonElement>('footer button')].at(-1)!.click();
    expect(saved).toHaveBeenCalledWith({ candleUp: '#00ff00', background: '#000000', grid: false });
  });

  it('applies a preset and resets to the site look', async () => {
    const { fixture, el } = await render();
    const saved = vi.fn();
    fixture.componentInstance.saved.subscribe(saved);
    const presets = [...el.querySelectorAll<HTMLButtonElement>('.preset')];
    presets.find((b) => b.textContent!.includes('MetaTrader'))!.click();
    fixture.detectChanges();
    [...el.querySelectorAll<HTMLButtonElement>('footer button')].at(-1)!.click();
    expect(saved).toHaveBeenLastCalledWith(
      expect.objectContaining({ background: '#000000', grid: false }),
    );
    el.querySelector<HTMLButtonElement>('.reset')!.click();
    [...el.querySelectorAll<HTMLButtonElement>('footer button')].at(-1)!.click();
    expect(saved).toHaveBeenLastCalledWith({});
  });

  it('picks the alert colour: white on a dark chart, black on a light one, back after reset', async () => {
    const { fixture, el } = await render('#121212');
    const saved = vi.fn();
    fixture.componentInstance.saved.subscribe(saved);
    const alert = () => el.querySelectorAll<HTMLInputElement>('input[type="color"]')[5];
    expect(el.querySelectorAll('.row')[5].textContent).toContain('Alertas');
    expect(alert().value).toBe('#ffffff');
    // A light background picked here turns the default alert black.
    const background = el.querySelectorAll<HTMLInputElement>('input[type="color"]')[4];
    background.value = '#eeeeee';
    background.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(alert().value).toBe('#000000');
    alert().value = '#FF0000';
    alert().dispatchEvent(new Event('input'));
    [...el.querySelectorAll<HTMLButtonElement>('footer button')].at(-1)!.click();
    expect(saved).toHaveBeenLastCalledWith(
      expect.objectContaining({ background: '#eeeeee', alert: '#ff0000' }),
    );
    el.querySelector<HTMLButtonElement>('.reset')!.click();
    fixture.detectChanges();
    expect(alert().value).toBe('#ffffff');
  });
});
