import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Pager, storedPageSize } from './pager';

describe('Pager', () => {
  let fixture: ComponentFixture<Pager>;
  let el: HTMLElement;

  const render = async (inputs: {
    page: number;
    hasNext: boolean;
    pages?: number;
    busy?: boolean;
    sizes?: number[];
    size?: number;
  }) => {
    fixture = TestBed.createComponent(Pager);
    for (const [name, value] of Object.entries(inputs)) {
      fixture.componentRef.setInput(name, value);
    }
    el = fixture.nativeElement;
    await fixture.whenStable();
  };
  const buttons = () => [...el.querySelectorAll('button')];

  it('hides itself when everything fits on one page', async () => {
    await render({ page: 0, hasNext: false });
    expect(el.querySelector('nav')).toBeNull();
  });

  it('shows the page and emits previous and next', async () => {
    await render({ page: 1, hasNext: true });
    expect(el.querySelector('nav')?.getAttribute('aria-label')).toBe('Páginas de la lista');
    expect(el.textContent).toContain('Página 2');
    let moves = '';
    fixture.componentInstance.previous.subscribe(() => (moves += '<'));
    fixture.componentInstance.next.subscribe(() => (moves += '>'));
    buttons()[0].click();
    buttons()[1].click();
    expect(moves).toBe('<>');
  });

  it('counts pages when the total is known and disables the ends', async () => {
    await render({ page: 2, hasNext: false, pages: 3 });
    expect(el.textContent).toContain('Página 3 de 3');
    expect(buttons().map((b) => b.disabled)).toEqual([false, true]);
  });

  it('disables both buttons while a page loads', async () => {
    await render({ page: 1, hasNext: true, busy: true });
    expect(buttons().every((b) => b.disabled)).toBe(true);
  });

  it('offers page sizes and emits the one picked', async () => {
    await render({ page: 0, hasNext: true, sizes: [10, 20, 50], size: 20 });
    const select = el.querySelector<HTMLSelectElement>('[data-testid="pager-size"]')!;
    expect(el.textContent).toContain('Por página');
    expect(select.value).toBe('20');
    let picked = 0;
    fixture.componentInstance.sizeChange.subscribe((n) => (picked = n));
    select.value = '50';
    select.dispatchEvent(new Event('change'));
    expect(picked).toBe(50);
  });

  it('stays visible on one page when a bigger size was picked, to shorten it again', async () => {
    await render({ page: 0, hasNext: false, sizes: [10, 20, 50], size: 50 });
    expect(el.querySelector('[data-testid="pager-size"]')).not.toBeNull();
    await render({ page: 0, hasNext: false, sizes: [10, 20, 50], size: 10 });
    expect(el.querySelector('nav')).toBeNull();
  });
});

describe('storedPageSize', () => {
  afterEach(() => localStorage.clear());

  it('starts with the fallback, keeps the size picked and ignores sizes not offered', () => {
    expect(storedPageSize('k', 20)()).toBe(20);
    storedPageSize('k', 20).set(50);
    expect(localStorage.getItem('k')).toBe('50');
    expect(storedPageSize('k', 20)()).toBe(50);
    localStorage.setItem('k', '7');
    expect(storedPageSize('k', 20)()).toBe(20);
  });

  it('can offer its own sizes', () => {
    localStorage.setItem('k', '15');
    expect(storedPageSize('k', 10)()).toBe(10);
    expect(storedPageSize('k', 10, [5, 10, 15, 30])()).toBe(15);
  });
});
