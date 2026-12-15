import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { returnFocusOnDestroy } from './return-focus';

@Component({
  selector: 'app-test-window',
  template: `<dialog open><button type="button" class="inside">x</button></dialog>`,
})
class TestWindow {
  constructor() {
    returnFocusOnDestroy();
  }
}

@Component({
  imports: [TestWindow],
  template: `<button type="button" class="opener" (click)="open.set(true)">open</button>
    <button type="button" class="other">other</button>
    @if (open()) {
      <app-test-window />
    }`,
})
class Host {
  readonly open = signal(false);
}

describe('returnFocusOnDestroy', () => {
  const flush = () => new Promise<void>((resolve) => queueMicrotask(resolve));

  const setup = async () => {
    const fixture = TestBed.createComponent(Host);
    document.body.appendChild(fixture.nativeElement);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const opener = root.querySelector<HTMLButtonElement>('.opener')!;
    opener.focus();
    fixture.componentInstance.open.set(true);
    await fixture.whenStable();
    root.querySelector<HTMLButtonElement>('.inside')!.focus();
    return { fixture, root, opener };
  };

  it('gives focus back to the opener when the window closes', async () => {
    const { fixture, opener } = await setup();
    fixture.componentInstance.open.set(false);
    await fixture.whenStable();
    await flush();
    expect(document.activeElement).toBe(opener);
    fixture.nativeElement.remove();
  });

  it('leaves focus where it is if something else took it', async () => {
    const { fixture, root } = await setup();
    const other = root.querySelector<HTMLButtonElement>('.other')!;
    other.focus();
    fixture.componentInstance.open.set(false);
    await fixture.whenStable();
    await flush();
    expect(document.activeElement).toBe(other);
    fixture.nativeElement.remove();
  });
});
