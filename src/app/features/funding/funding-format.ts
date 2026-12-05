// Money and dates of the funded accounts tool. Numbers stay en-US (1,250.00) in every language,
// as everywhere on the site.

const usd = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** "$1,250.00", "-$40.00"; with `signed`, "+$1,250.00" too. */
export function money(value: number, signed = false): string {
  const text = usd.format(Math.abs(value));
  if (value < 0) return `-${text}`;
  return signed && value > 0 ? `+${text}` : text;
}

/** "$121.3k", "$950": short amounts for chart axes. */
export function compactMoney(value: number): string {
  const abs = Math.abs(value);
  const text = abs >= 1000 ? `$${(abs / 1000).toFixed(1)}k` : `$${abs.toFixed(0)}`;
  return value < 0 ? `-${text}` : text;
}

/** "+1.25%", "-0.40%". */
export function percent(value: number, signed = true): string {
  const text = `${Math.abs(value).toFixed(2)}%`;
  if (value < 0) return `-${text}`;
  return signed && value > 0 ? `+${text}` : text;
}

/** A calendar day (YYYY-MM-DD) as a Date at noon UTC, for the `localDate` pipe with 'UTC'. */
export function dayDate(date: string): Date {
  return new Date(`${date}T12:00:00Z`);
}

/** The first day of a month (YYYY-MM) at noon UTC. */
export function monthDate(month: string): Date {
  return dayDate(`${month}-01`);
}

/** 'up', 'down' or '' for coloring a result. */
export function tone(value: number): 'up' | 'down' | '' {
  return value > 0 ? 'up' : value < 0 ? 'down' : '';
}

/** Opens a `<dialog>` as a modal; browsers (and test DOMs) without modals still show it. */
export function openDialog(dialog: HTMLDialogElement | undefined): void {
  if (!dialog || dialog.open) return;
  if (dialog.showModal) dialog.showModal();
  else dialog.setAttribute('open', '');
}

export function closeDialog(dialog: HTMLDialogElement | undefined): void {
  if (!dialog) return;
  if (dialog.close) dialog.close();
  else dialog.removeAttribute('open');
}
