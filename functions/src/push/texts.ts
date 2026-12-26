import type { PushLang } from './send.js';

/** Words of the notifications, in the language each device was set up in. */
export const PUSH_TEXTS = {
  es: {
    alertTitle: (symbol: string, price: string) => `${symbol} llegó a ${price}`,
    alertAbove: 'El precio subió hasta tu alerta.',
    alertBelow: 'El precio bajó hasta tu alerta.',
    fundingTitle: (name: string) => `${name}: cierre del día`,
    fundingBody: (date: string, balance: string, change: string, pct: string) =>
      `Cerró el ${date} en ${balance} USD (${change}, ${pct}).`,
    fundingMoved: 'Hubo depósitos o retiros ese día.',
    fundingDailyLoss: 'Pasó el límite de pérdida diaria.',
    target: (name: string) => `${name} llegó al objetivo de ganancia`,
    targetBody: (balance: string) =>
      `El saldo está en ${balance} USD. Revisa los pasos de tu firma para la siguiente fase.`,
    month: (name: string) => `${name} cumplió la meta del mes`,
    monthBody: (pnl: string, goal: string) => `Lleva ${pnl} USD este mes; la meta era ${goal} USD.`,
    monthBodyCushion: (pnl: string, cushion: string, goal: string) =>
      `Lleva ${pnl} USD este mes y ${cushion} USD del colchón; la meta era ${goal} USD.`,
    dailyLoss: (name: string) => `${name} pasó el límite de pérdida diaria`,
    dailyLossBody: (date: string, pnl: string, limit: string) =>
      `El ${date} cerró en ${pnl} USD; el límite es ${limit} USD.`,
    drawdown: (name: string) => `${name} pasó el drawdown máximo`,
    drawdownBody: (balance: string, floor: string) =>
      `El saldo está en ${balance} USD, por debajo del mínimo de ${floor} USD.`,
  },
  en: {
    alertTitle: (symbol: string, price: string) => `${symbol} reached ${price}`,
    alertAbove: 'The price rose to your alert.',
    alertBelow: 'The price fell to your alert.',
    fundingTitle: (name: string) => `${name}: daily close`,
    fundingBody: (date: string, balance: string, change: string, pct: string) =>
      `Closed ${date} at ${balance} USD (${change}, ${pct}).`,
    fundingMoved: 'There were deposits or withdrawals that day.',
    fundingDailyLoss: 'It went past the daily loss limit.',
    target: (name: string) => `${name} reached its profit target`,
    targetBody: (balance: string) =>
      `The balance is ${balance} USD. Check your firm's steps for the next phase.`,
    month: (name: string) => `${name} met this month's goal`,
    monthBody: (pnl: string, goal: string) =>
      `It made ${pnl} USD this month; the goal was ${goal} USD.`,
    monthBodyCushion: (pnl: string, cushion: string, goal: string) =>
      `It made ${pnl} USD this month plus ${cushion} USD from the cushion; the goal was ${goal} USD.`,
    dailyLoss: (name: string) => `${name} went past the daily loss limit`,
    dailyLossBody: (date: string, pnl: string, limit: string) =>
      `${date} closed at ${pnl} USD; the limit is ${limit} USD.`,
    drawdown: (name: string) => `${name} went past the maximum drawdown`,
    drawdownBody: (balance: string, floor: string) =>
      `The balance is ${balance} USD, below the ${floor} USD floor.`,
  },
  pt: {
    alertTitle: (symbol: string, price: string) => `${symbol} chegou a ${price}`,
    alertAbove: 'O preço subiu até o seu alerta.',
    alertBelow: 'O preço caiu até o seu alerta.',
    fundingTitle: (name: string) => `${name}: fechamento do dia`,
    fundingBody: (date: string, balance: string, change: string, pct: string) =>
      `Fechou em ${date} com ${balance} USD (${change}, ${pct}).`,
    fundingMoved: 'Houve depósitos ou saques nesse dia.',
    fundingDailyLoss: 'Passou do limite de perda diária.',
    target: (name: string) => `${name} atingiu a meta de lucro`,
    targetBody: (balance: string) =>
      `O saldo está em ${balance} USD. Confira os passos da sua mesa para a próxima fase.`,
    month: (name: string) => `${name} cumpriu a meta do mês`,
    monthBody: (pnl: string, goal: string) => `Fez ${pnl} USD este mês; a meta era ${goal} USD.`,
    monthBodyCushion: (pnl: string, cushion: string, goal: string) =>
      `Fez ${pnl} USD este mês e ${cushion} USD do colchão; a meta era ${goal} USD.`,
    dailyLoss: (name: string) => `${name} passou do limite de perda diária`,
    dailyLossBody: (date: string, pnl: string, limit: string) =>
      `${date} fechou em ${pnl} USD; o limite é ${limit} USD.`,
    drawdown: (name: string) => `${name} passou do drawdown máximo`,
    drawdownBody: (balance: string, floor: string) =>
      `O saldo está em ${balance} USD, abaixo do mínimo de ${floor} USD.`,
  },
} satisfies Record<PushLang, unknown>;

const LOCALE: Record<PushLang, string> = { es: 'es-BO', en: 'en-US', pt: 'pt-BR' };

/** 10.523,4 in Spanish, 10,523.4 in English. */
export function number(lang: PushLang, value: number, digits = 2): string {
  return new Intl.NumberFormat(LOCALE[lang], {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

/** +12,50 or −3,10: the sign always shows. */
export function signed(lang: PushLang, value: number, digits = 2): string {
  return (value > 0 ? '+' : value < 0 ? '−' : '') + number(lang, Math.abs(value), digits);
}

/** 2026-12-14 as "14 dic", "Dec 14", "14 de dez.". */
export function shortDate(lang: PushLang, date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Intl.DateTimeFormat(LOCALE[lang], {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(Date.UTC(y, m - 1, d));
}
