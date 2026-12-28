import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { Clamp } from './clamp';

@Component({
  imports: [Clamp],
  template: `
    <p #c="clamp" [appClamp]="text()">{{ text() }}</p>
    @if (c.overflows()) {
      <button type="button" (click)="c.toggle()">{{ c.open() ? 'menos' : 'más' }}</button>
    }
  `,
})
class Host {
  readonly text = signal('Una nota larga');
}

describe('Clamp', () => {
  const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));

  afterEach(() => vi.restoreAllMocks());

  const render = async (scroll: number, client: number) => {
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(scroll);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(client);
    TestBed.configureTestingModule({ imports: [Host] });
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    await frame();
    await fixture.whenStable();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  };

  it('clamps the text and offers the rest only when something was cut', async () => {
    const { fixture, el } = await render(120, 60);
    const p = el.querySelector('p')!;
    expect(p.classList).toContain('clamp');
    expect(p.classList).toContain('clamped');
    const more = el.querySelector('button')!;
    expect(more.textContent).toContain('más');
    more.click();
    await fixture.whenStable();
    expect(p.classList).not.toContain('clamped');
    expect(el.querySelector('button')!.textContent).toContain('menos');
    el.querySelector('button')!.click();
    await fixture.whenStable();
    expect(p.classList).toContain('clamped');
  });

  it('offers nothing when the text fits', async () => {
    const { el } = await render(60, 60);
    expect(el.querySelector('p')!.classList).toContain('clamped');
    expect(el.querySelector('button')).toBeNull();
  });
});
