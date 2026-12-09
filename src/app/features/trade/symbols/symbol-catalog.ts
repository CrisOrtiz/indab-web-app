/**
 * Sorting a broker's symbols into TradingView-like groups and drawing their icons, from the
 * symbol's name alone (brokers name them alike: EURUSD, XAUUSD, NAS100, BTCUSD…). Icons are our
 * own glyphs, never third-party logos.
 */
export type SymbolGroup = 'forex' | 'metals' | 'indices' | 'crypto' | 'energy' | 'other';

export const SYMBOL_GROUPS: readonly SymbolGroup[] = [
  'forex',
  'metals',
  'indices',
  'crypto',
  'energy',
  'other',
];

/** Each currency's flag (`public/symbols/flags`, flag-icons, MIT). */
const FLAGS: Record<string, string> = {
  USD: 'us',
  EUR: 'eu',
  JPY: 'jp',
  GBP: 'gb',
  CHF: 'ch',
  AUD: 'au',
  NZD: 'nz',
  CAD: 'ca',
  CNH: 'cn',
  CNY: 'cn',
  HKD: 'hk',
  SGD: 'sg',
  SEK: 'se',
  NOK: 'no',
  DKK: 'dk',
  MXN: 'mx',
  ZAR: 'za',
  TRY: 'tr',
  PLN: 'pl',
  HUF: 'hu',
  CZK: 'cz',
  BRL: 'br',
};

/** Metals drawn for INDAB (`public/symbols/own`). */
const METALS: Record<string, string> = {
  XAU: 'gold',
  XAG: 'silver',
  XPT: 'platinum',
  XPD: 'palladium',
};

/** Coins with an icon in `public/symbols/crypto` (cryptocurrency-icons, CC0). */
const CRYPTO = [
  'DOGE',
  'AVAX',
  'LINK',
  'BTC',
  'ETH',
  'LTC',
  'XRP',
  'SOL',
  'ADA',
  'DOT',
  'BNB',
  'BCH',
  'XLM',
];

const flag = (code: string) => `/symbols/flags/${FLAGS[code]}.svg`;
const own = (name: string) => `/symbols/own/${name}.svg`;

const INDICES =
  /^(US30|US500|US2000|NAS100|USTEC|US100|SPX500|SPX|NDX|DJ30|WS30|UK100|GER40|DE40|GER30|DE30|FRA40|F40|EU50|STOXX50|ESP35|IT40|JP225|JPN225|NI225|AUS200|HK50|HSI|CHINA50|CN50|CHINAH|SWI20|NETH25|SA40|VIX|DXY|USDX)/;
const ENERGY = /^(XTI|XBR|XNG|WTI|BRENT|USOIL|UKOIL|SPOTCRUDE|SPOTBRENT|NATGAS|NGAS|CL|BRN)/;

/** The symbol name with broker suffixes and separators removed: "XAUUSD.r" → "XAUUSD". */
export function cleanSymbol(name: string): string {
  return name
    .toUpperCase()
    .split(/[._\s]/)[0]
    .replace(/[^A-Z0-9]/g, '');
}

export interface SymbolLook {
  group: SymbolGroup;
  /** One or two images: a pair shows base and quote overlapped. */
  icons: string[];
}

/** The group and icon of a symbol. */
export function symbolLook(name: string): SymbolLook {
  const s = cleanSymbol(name);
  const base3 = s.slice(0, 3);
  const quote = s.slice(3);
  if (METALS[base3]) {
    return { group: 'metals', icons: [own(METALS[base3]), ...(FLAGS[quote] ? [flag(quote)] : [])] };
  }
  const coin = CRYPTO.find((c) => s.startsWith(c));
  if (coin) {
    const rest = s.slice(coin.length);
    return {
      group: 'crypto',
      icons: [`/symbols/crypto/${coin.toLowerCase()}.svg`, ...(FLAGS[rest] ? [flag(rest)] : [])],
    };
  }
  if (s.length === 6 && FLAGS[base3] && FLAGS[quote]) {
    return { group: 'forex', icons: [flag(base3), flag(quote)] };
  }
  if (INDICES.test(s)) return { group: 'indices', icons: [own('index')] };
  if (ENERGY.test(s)) return { group: 'energy', icons: [own('energy')] };
  return { group: 'other', icons: [own('other')] };
}

/** Symbols matching the search (name or description, any order of words), best matches first. */
export function searchSymbols<T extends { name: string; description: string }>(
  list: readonly T[],
  query: string,
): T[] {
  const words = query.trim().toUpperCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [...list];
  const score = (item: T) => {
    const name = cleanSymbol(item.name);
    const text = `${name} ${item.description.toUpperCase()}`;
    if (!words.every((w) => text.includes(w))) return -1;
    const first = words[0];
    return name === first ? 0 : name.startsWith(first) ? 1 : name.includes(first) ? 2 : 3;
  };
  return list
    .map((item) => ({ item, rank: score(item) }))
    .filter((x) => x.rank >= 0)
    .sort((a, b) => a.rank - b.rank || a.item.name.localeCompare(b.item.name))
    .map((x) => x.item);
}
