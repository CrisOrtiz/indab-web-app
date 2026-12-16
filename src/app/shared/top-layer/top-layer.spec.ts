import { lower, raise } from './top-layer';

/** A tip whose popover calls are counted; `open` stands for `:popover-open`. */
function fakeTip(popover = true) {
  const el = document.createElement('span');
  if (popover) el.setAttribute('popover', 'manual');
  const calls = { show: 0, hide: 0 };
  let open = false;
  Object.assign(el, {
    showPopover: () => {
      calls.show++;
      open = true;
    },
    hidePopover: () => {
      calls.hide++;
      open = false;
    },
    matches: (selector: string) => selector === ':popover-open' && open,
  });
  return { el, calls };
}

describe('top layer', () => {
  it('shows a tip above the page once and takes it out again', () => {
    const { el, calls } = fakeTip();
    raise(el);
    raise(el);
    expect(calls.show).toBe(1);
    lower(el);
    lower(el);
    expect(calls.hide).toBe(1);
  });

  it('leaves alone an element that is not a popover, or a browser without popovers', () => {
    const { el, calls } = fakeTip(false);
    raise(el);
    expect(calls.show).toBe(0);
    const plain = document.createElement('span');
    plain.setAttribute('popover', 'manual');
    Object.assign(plain, { showPopover: undefined, hidePopover: undefined });
    expect(() => raise(plain)).not.toThrow();
    expect(() => lower(plain)).not.toThrow();
    expect(() => raise(null)).not.toThrow();
  });

  it('survives a browser that refuses to show it', () => {
    const { el } = fakeTip();
    el.showPopover = () => {
      throw new DOMException('not connected', 'InvalidStateError');
    };
    expect(() => raise(el)).not.toThrow();
  });
});
