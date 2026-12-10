import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { Snackbar, SnackbarTone } from './snackbar';

@Component({
  imports: [Snackbar],
  template: `<app-snackbar
    [message]="message()"
    [tone]="tone()"
    closeLabel="Cerrar"
    (closed)="message.set(null)"
  />`,
})
class Host {
  readonly message = signal<string | null>(null);
  readonly tone = signal<SnackbarTone>('success');
}

describe('Snackbar', () => {
  afterEach(() => vi.useRealTimers());

  it('shows a message as an alert when it is an error, and closes with its ×', async () => {
    const fixture = TestBed.createComponent(Host);
    const el: HTMLElement = fixture.nativeElement;
    fixture.componentInstance.tone.set('error');
    fixture.componentInstance.message.set('Margen insuficiente para esta orden.');
    await fixture.whenStable();
    const bar = el.querySelector('[data-testid="snackbar"]')!;
    expect(bar.getAttribute('role')).toBe('alert');
    expect(bar.textContent).toContain('Margen insuficiente');
    el.querySelector<HTMLButtonElement>('[aria-label="Cerrar"]')!.click();
    await fixture.whenStable();
    expect(el.querySelector('[data-testid="snackbar"]')).toBeNull();
  });

  it('goes by itself after a few seconds', async () => {
    vi.useFakeTimers();
    const fixture = TestBed.createComponent(Host);
    const el: HTMLElement = fixture.nativeElement;
    fixture.componentInstance.message.set('Orden enviada.');
    fixture.detectChanges();
    expect(el.querySelector('[role="status"]')).not.toBeNull();
    vi.advanceTimersByTime(4000);
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="snackbar"]')).toBeNull();
  });
});
