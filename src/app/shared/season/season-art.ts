import { SeasonKey } from '../../core/season/season';

// The art of each season (Cris, 2026-12-29): small SVG pieces drawn around 0,0 (about 40 px
// across), placed around the loader's logo, hung on the garland and thrown by the animation.
// Plain constant markup written here, never user text, so the components may trust it.

const GOLD = '#c8901a';

/** One drawing, about 40 x 40 around 0,0. */
type Piece = string;

const firework = (color: string): Piece =>
  `<g stroke="${color}" stroke-width="3" stroke-linecap="round" fill="none"><path d="M0-20V-9M0 9V20M-20 0H-9M9 0H20M-14-14l6 6M8 8l6 6M14-14l-6 6M-8 8l-6 6"/></g>`;
const champagne: Piece = `<g><path d="M-7-18h14l-2 16q-5 6-10 0z" fill="#f5d06f" stroke="${GOLD}" stroke-width="1"/><path d="M0 0v14M-6 14h12" stroke="${GOLD}" stroke-width="1.6"/><circle cx="-2" cy="-12" r="1.2" fill="#fff"/><circle cx="2" cy="-8" r="1" fill="#fff"/></g>`;
const bill: Piece = `<g><rect x="-14" y="-8" width="28" height="16" rx="2" fill="#7fb77e" stroke="#3d7a3c"/><circle r="4" fill="none" stroke="#3d7a3c"/></g>`;
/** A Japanese candlestick: green when it rose, red when it fell. */
const candle = (up: boolean, body = 16): Piece =>
  `<g><path d="M0-${body / 2 + 7}V${body / 2 + 7}" stroke="${up ? '#1a9e5c' : '#d64545'}" stroke-width="2"/><rect x="-5" y="-${body / 2}" width="10" height="${body}" rx="1" fill="${up ? '#26a69a' : '#ef5350'}"/></g>`;
/**
 * The market's green bull charging and red bear rearing up (Cris's picture), white-edged like
 * stickers: the white copy behind gives one outline round the whole animal.
 */
const bull: Piece = `<g><g fill="#fff" stroke="#fff" stroke-width="2.6" stroke-linejoin="round"><path d="M-15-3C-17-4-20-8-19-11L-17-11C-18-8-16-6-14-5Z"/><path d="M11-6C12-10 15-12 18-12C16-10 14-9 13-5Z"/><path d="M-13 0C-15 3-18 5-21 6L-21 8.5L-17 8.5C-14 7-11 5-9 3Z"/><path d="M-10 2C-11 6-12 9-12 12L-15 13L-15 11L-14 9C-14 6-14 3-13 0Z"/><path d="M2 4C3 7 4 9 7 10L8 12L5 13L3 11C1 9-1 7-1 5Z"/><path d="M8 1C11 4 14 6 17 8L19 8L19 10.5L15 10.5C12 9 9 7 6 5Z"/><path d="M-15-3C-15-7-11-9-6-9C-3-10-1-13 3-13C7-13 10-10 11-7C13-6 15-5 17-2C19 0 20 2 19 4C18 5 16 5 15 4C13 4 12 3 10 3C8 5 5 6 2 6C-3 7-8 6-11 5C-14 4-15 1-15-3Z"/><path d="M13-5C15-9 18-10 21-9C19-8 17-7 15-3Z"/></g><g fill="#2f9e44"><path d="M-15-3C-17-4-20-8-19-11L-17-11C-18-8-16-6-14-5Z"/><path d="M11-6C12-10 15-12 18-12C16-10 14-9 13-5Z"/><path d="M-13 0C-15 3-18 5-21 6L-21 8.5L-17 8.5C-14 7-11 5-9 3Z"/><path d="M-10 2C-11 6-12 9-12 12L-15 13L-15 11L-14 9C-14 6-14 3-13 0Z"/><path d="M2 4C3 7 4 9 7 10L8 12L5 13L3 11C1 9-1 7-1 5Z"/><path d="M8 1C11 4 14 6 17 8L19 8L19 10.5L15 10.5C12 9 9 7 6 5Z"/><path d="M-15-3C-15-7-11-9-6-9C-3-10-1-13 3-13C7-13 10-10 11-7C13-6 15-5 17-2C19 0 20 2 19 4C18 5 16 5 15 4C13 4 12 3 10 3C8 5 5 6 2 6C-3 7-8 6-11 5C-14 4-15 1-15-3Z"/><path d="M13-5C15-9 18-10 21-9C19-8 17-7 15-3Z"/></g></g>`;
const bear: Piece = `<g><g fill="#fff" stroke="#fff" stroke-width="2.6" stroke-linejoin="round"><path d="M-4-4C-7-2-10 0-13 1C-15 2-14 4-12 3.5C-9 3-6 1-3 0Z"/><path d="M-2-12C4-13 8-8 8-1C8 5 6 9 4 11L5 15L1 15L0 12C-1 12-2 12-3 12L-3 15L-7 15L-6 10C-8 7-8 1-6-4C-6-8-5-11-2-12Z"/><path d="M-3.2-17a1.8 1.8 0 1 0-3.6 0a1.8 1.8 0 1 0 3.6 0Z"/><path d="M-4-16C-6-18-9-17-10-15L-14-14C-15-13-14-11-12-11L-9-10C-6-9-3-10-3-12Z"/><path d="M-4-10C-8-9-11-8-14-8C-16-8-17-6-15-5C-12-4-8-4-4-5Z"/></g><g fill="#b3261e"><path d="M-4-4C-7-2-10 0-13 1C-15 2-14 4-12 3.5C-9 3-6 1-3 0Z"/><path d="M-2-12C4-13 8-8 8-1C8 5 6 9 4 11L5 15L1 15L0 12C-1 12-2 12-3 12L-3 15L-7 15L-6 10C-8 7-8 1-6-4C-6-8-5-11-2-12Z"/><path d="M-3.2-17a1.8 1.8 0 1 0-3.6 0a1.8 1.8 0 1 0 3.6 0Z"/><path d="M-4-16C-6-18-9-17-10-15L-14-14C-15-13-14-11-12-11L-9-10C-6-9-3-10-3-12Z"/><path d="M-4-10C-8-9-11-8-14-8C-16-8-17-6-15-5C-12-4-8-4-4-5Z"/></g></g>`;
/** A golden spiral, and the Fibonacci retracement levels of the chart. */
const spiral: Piece = `<g fill="none" stroke="${GOLD}" stroke-width="2.2" stroke-linecap="round"><path d="M0 0q0-3 3-3q4 0 4 4q0 6-6 6q-9 0-9-9q0-13 13-13q19 0 19 19"/></g>`;
const fibLevels: Piece = `<g stroke-width="2"><path d="M-16-12h32" stroke="#787b86"/><path d="M-16-4h32" stroke="#f23645"/><path d="M-16 2h32" stroke="#4caf50"/><path d="M-16 8h32" stroke="#089981"/><path d="M-16 14h32" stroke="#2962ff"/></g>`;
const golden: Piece = `<g><circle r="11" fill="${GOLD}"/><text y="4.5" text-anchor="middle" font-size="13" font-weight="700" font-family="Georgia,serif" fill="#fff">φ</text></g>`;
/** A dollar bill. */
const dollar: Piece = `<g><rect x="-15" y="-8" width="30" height="16" rx="2" fill="#85bb65" stroke="#3d7a3c"/><text y="5" text-anchor="middle" font-size="13" font-weight="700" font-family="Arial,sans-serif" fill="#2f5e2e">$</text></g>`;
const ekeko: Piece = `<g transform="translate(0 6)"><circle cy="-22" r="8" fill="#e0a77a"/><path d="M-8-26q8-10 16 0z" fill="#d62828"/><path d="M-4-19q4 3 8 0" stroke="#3a2e2a" stroke-width="2" fill="none"/><path d="M-11-12h22l3 24h-28z" fill="#457b9d"/><rect x="-17" y="-10" width="10" height="7" rx="1" fill="#7fb77e" stroke="#3d7a3c" stroke-width=".7"/><rect x="7" y="-6" width="10" height="7" rx="1" fill="#7fb77e" stroke="#3d7a3c" stroke-width=".7"/><rect x="-6" y="0" width="12" height="9" rx="1.5" fill="#f4a261"/></g>`;
const balloon = (color: string): Piece =>
  `<g><ellipse cy="-6" rx="11" ry="14" fill="${color}"/><path d="M0 8q-4 8 2 14" stroke="#999" fill="none"/></g>`;
const confetti = (color: string): Piece =>
  `<rect x="-4" y="-2" width="8" height="4" rx="1" fill="${color}"/>`;
const serpentine = (color: string): Piece =>
  `<path d="M-4-18c8 6-6 10 2 16s-6 10 2 16" stroke="${color}" stroke-width="2.5" fill="none"/>`;
/** Carnival foam spray can ("chisguete") with a puff of foam. */
const foamCan: Piece = `<g transform="rotate(-25)"><rect x="-7" y="-8" width="14" height="24" rx="3" fill="#00bbf9"/><rect x="-7" y="-2" width="14" height="6" fill="#fee440"/><rect x="-3" y="-14" width="6" height="6" fill="#555"/><path d="M3-12h6" stroke="#555" stroke-width="2"/><circle cx="14" cy="-14" r="4" fill="#fff" stroke="#ddd"/><circle cx="19" cy="-18" r="3" fill="#fff" stroke="#ddd"/><circle cx="20" cy="-11" r="2.5" fill="#fff" stroke="#ddd"/></g>`;
/** Carnival eye mask. */
const mask = (color: string): Piece =>
  `<g><path d="M-18-6q9-6 18 0q9-6 18 0q1 12-8 12q-6 0-10-5q-4 5-10 5q-9 0-8-12z" fill="${color}"/><ellipse cx="-8" cy="0" rx="4" ry="3" fill="#fff"/><ellipse cx="8" cy="0" rx="4" ry="3" fill="#fff"/><path d="M14-6q8-10 4-18" stroke="#f9c74f" stroke-width="2" fill="none"/></g>`;
const lantern: Piece = `<g><path d="M0-22V-16" stroke="${GOLD}" stroke-width="2"/><ellipse rx="13" ry="16" fill="#d62828"/><rect x="-7" y="-17" width="14" height="4" fill="${GOLD}"/><rect x="-7" y="13" width="14" height="4" fill="${GOLD}"/><path d="M0 17v6" stroke="${GOLD}" stroke-width="2"/></g>`;
const coin: Piece = `<g><circle r="11" fill="${GOLD}"/><rect x="-3.5" y="-3.5" width="7" height="7" fill="#fff"/></g>`;
const heart = (color: string): Piece =>
  `<path d="M0 10C-14-1-17-12-8-17C-4-19 0-15 0-11C0-15 4-19 8-17C17-12 14-1 0 10Z" fill="${color}"/>`;
const flower = (color: string, center = '#f2c94c'): Piece =>
  `<g>${[0, 72, 144, 216, 288]
    .map((a) => `<ellipse cy="-9" rx="6" ry="9" fill="${color}" transform="rotate(${a})"/>`)
    .join('')}<circle r="5" fill="${center}"/></g>`;
const tie: Piece = `<g><path d="M-16-8L0 0L-16 8ZM16-8L0 0L16 8Z" fill="#3d8bd4"/><circle r="4" fill="#2a6fb0"/></g>`;
const necktie: Piece = `<path d="M-4-16h8l-2 5 5 20-7 6-7-6 5-20z" fill="#c1121f"/>`;
const mustache: Piece = `<path d="M0 0q-8-8-18-2q-6 4-10-2q2 10 12 10q10 0 16-6q6 6 16 6q10 0 12-10q-4 6-10 2q-10-6-18 2z" fill="#3a2e2a"/>`;
const egg: Piece = `<g><ellipse rx="13" ry="17" fill="#ffd6e0"/><path d="M-12-3l6 4 6-4 6 4 6-4M-11 7l6-4 5 4 6-4 5 4" stroke="#9b5de5" stroke-width="2" fill="none"/></g>`;
const car: Piece = `<g><rect x="-14" y="-4" width="28" height="10" rx="3" fill="#e63946"/><rect x="-8" y="-11" width="14" height="8" rx="2" fill="#e63946"/><circle cx="-8" cy="8" r="4" fill="#333"/><circle cx="8" cy="8" r="4" fill="#333"/></g>`;
const ball: Piece = `<g><circle r="11" fill="#fee440"/><path d="M-11 0h22M0-11q7 11 0 22" stroke="#00bbf9" stroke-width="2.5" fill="none"/></g>`;
const hardHat: Piece = `<g><path d="M-16 4q0-16 16-16t16 16z" fill="#f9c74f"/><rect x="-19" y="3" width="38" height="5" rx="2" fill="#e9b72f"/><path d="M0-12v10" stroke="#e9b72f" stroke-width="3"/></g>`;
const book: Piece = `<g><rect x="-14" y="-10" width="13" height="20" fill="#457b9d"/><rect x="1" y="-10" width="13" height="20" fill="#1d3557"/><path d="M0-10v20" stroke="#fff"/></g>`;
const books: Piece = `<g><rect x="-16" y="-10" width="32" height="7" fill="#457b9d"/><rect x="-14" y="-3" width="30" height="7" fill="#e63946"/><rect x="-17" y="4" width="33" height="7" fill="#f4a261"/></g>`;
const pizza: Piece = `<g><path d="M0-20L18 16Q0 24-18 16Z" fill="#f6bd60"/><path d="M-18 16Q0 24 18 16L16 12Q0 19-16 12Z" fill="#c97b2a"/><circle cx="-4" cy="4" r="3" fill="#d62828"/><circle cx="6" cy="8" r="3" fill="#d62828"/></g>`;
const bitcoin: Piece = `<g><circle r="11" fill="#f7931a"/><text y="5" font-size="14" font-weight="700" text-anchor="middle" fill="#fff" font-family="sans-serif">₿</text></g>`;
const board: Piece = `<g><rect x="-20" y="-14" width="40" height="28" rx="2" fill="#2d6a4f" stroke="#8b5e34" stroke-width="3"/><path d="M-13-5h14M-13 2h20" stroke="#fff" stroke-width="1.5"/></g>`;
const apple: Piece = `<g><circle cx="-5" cy="2" r="9" fill="#d62828"/><circle cx="5" cy="2" r="9" fill="#d62828"/><path d="M0-6q1-5 5-7" stroke="#6b4226" stroke-width="2" fill="none"/><path d="M1-8q6-5 10 0q-6 3-10 0" fill="#52b788"/></g>`;
const pencil: Piece = `<g transform="rotate(40)"><rect x="-3.5" y="-16" width="7" height="28" fill="#f4c430"/><path d="M-3.5 12L0 20L3.5 12Z" fill="#e0b080"/><rect x="-3.5" y="-20" width="7" height="5" fill="#ef476f"/></g>`;
const star = (color: string): Piece =>
  `<path d="M0-12L3.5-3.7L12-3.7L5.2 1.4L7.8 9.7L0 4.8L-7.8 9.7L-5.2 1.4L-12-3.7L-3.5-3.7Z" fill="${color}"/>`;
const leaf = (color: string): Piece =>
  `<path d="M0-14L4-5L12-8L8 0L14 4L5 5L6 14L0 8L-6 14L-5 5L-14 4L-8 0L-12-8L-4-5Z" fill="${color}"/>`;
const turkey: Piece = `<g><ellipse cy="10" rx="22" ry="5" fill="#ddd"/><ellipse cy="2" rx="17" ry="10" fill="#b5651d"/><ellipse cx="-4" cy="-1" rx="7" ry="4" fill="#d4883a" opacity=".7"/><path d="M13-4l8-6M15 0l9-3" stroke="#b5651d" stroke-width="4" stroke-linecap="round"/><circle cx="21" cy="-10" r="2.5" fill="#fff"/><circle cx="24" cy="-3" r="2.5" fill="#fff"/></g>`;
const pumpkin: Piece = `<g><ellipse rx="17" ry="13" fill="#f77f00"/><ellipse rx="7" ry="13" fill="#f4a261" opacity=".5"/><rect x="-2" y="-18" width="4" height="7" fill="#2d6a4f"/><path d="M-8-3l4-4 4 4zM4-3l4-4 4 4zM-9 5q9 6 18 0" fill="#222"/></g>`;
const bat: Piece = `<path transform="translate(0 -4)" d="M0 0q-6-8-16-6q6 3 4 8q-4-3-8 0q4 2 4 6q6-6 16-2q10-4 16 2q0-4 4-6q-4-3-8 0q-2-5 4-8q-10-2-16 6z" fill="#333"/>`;
const snow: Piece = `<g stroke="#9db4c8" stroke-width="2" stroke-linecap="round"><path d="M0-10V10M-9-5L9 5M-9 5L9-5"/></g>`;
const partyHat: Piece = `<g><path d="M-14 16L0-16L14 16Z" fill="#9b5de5"/><path d="M-9 8H9M-5-2H5" stroke="#f9c74f" stroke-width="3"/><circle cy="-17" r="4" fill="#f15bb5"/></g>`;
const gift: Piece = `<g><rect x="-12" y="-6" width="24" height="18" fill="#00bbf9"/><rect x="-14" y="-11" width="28" height="6" fill="#0096c7"/><path d="M0-11v23" stroke="#f15bb5" stroke-width="4"/><path d="M0-11q-10-10-10-2q0 3 10 2q10 1 10-2q0-8-10 2" fill="#f15bb5"/></g>`;
const santaHat: Piece = `<g><path d="M-38 10Q-26-34 20-28Q34-24 36-6Q24-14 22 4Z" fill="#c1121f"/><rect x="-42" y="2" width="78" height="12" rx="6" fill="#fff" stroke="#ddd"/><circle cx="38" cy="-4" r="8" fill="#fff" stroke="#ddd"/></g>`;
const chullo: Piece = `<g><path d="M-34 14Q-32-22 0-24Q32-22 34 14Z" fill="#d62828"/><path d="M-33 6H33M-30-3H30" stroke="#f9c74f" stroke-width="3.5"/><path d="M-28 2l5-4 5 4 5-4 5 4 5-4 5 4 5-4 5 4 5-4 5 4 5-4" stroke="#2a9d8f" stroke-width="1.8" fill="none"/><path d="M-34 12h8v18l-4 3-4-3zM26 12h8v18l-4 3-4-3z" fill="#d62828"/><path d="M-30 33v10M30 33v10" stroke="#f9c74f" stroke-width="2"/><circle cy="-27" r="5.5" fill="#f9c74f"/></g>`;
/** A flag on a pole: stripes from top to bottom, or one of the special patterns. */
const flag = (stripes: string[] | 'potosi' | 'chuquisaca' | 'usa' | 'brazil'): Piece => {
  const w = 34;
  const h = 24;
  let cloth: string;
  if (stripes === 'potosi') {
    cloth = `<rect width="${w}" height="${h}" fill="#fff"/><rect width="${w / 2}" height="${h / 2}" fill="#c8102e"/><rect x="${w / 2}" y="${h / 2}" width="${w / 2}" height="${h / 2}" fill="#c8102e"/>`;
  } else if (stripes === 'chuquisaca') {
    cloth = `<rect width="${w}" height="${h}" fill="#fff"/><path d="M2 2L${w - 2} ${h - 2}M${w - 2} 2L2 ${h - 2}" stroke="#c8102e" stroke-width="4"/>`;
  } else if (stripes === 'usa') {
    cloth = `${[0, 1, 2, 3, 4, 5, 6].map((i) => `<rect y="${(i * h) / 7}" width="${w}" height="${h / 7}" fill="${i % 2 ? '#fff' : '#b22234'}"/>`).join('')}<rect width="14" height="13" fill="#3c3b6e"/>`;
  } else if (stripes === 'brazil') {
    cloth = `<rect width="${w}" height="${h}" fill="#009c3b"/><path d="M${w / 2} 3L${w - 3} ${h / 2}L${w / 2} ${h - 3}L3 ${h / 2}Z" fill="#ffdf00"/><circle cx="${w / 2}" cy="${h / 2}" r="5" fill="#002776"/>`;
  } else {
    const band = h / stripes.length;
    cloth = stripes
      .map((c, i) => `<rect y="${i * band}" width="${w}" height="${band}" fill="${c}"/>`)
      .join('');
  }
  return `<g transform="translate(-${w / 2} -${h / 2})"><path d="M0 0V${h + 22}" stroke="#666" stroke-width="2"/>${cloth}<rect width="${w}" height="${h}" fill="none" stroke="#bbb" stroke-width=".6"/></g>`;
};

const BOLIVIA = ['#d52b1e', '#f9e300', '#007934'];
const FLAGS = {
  oruro: flag(['#9b1b1f']),
  tarija: flag(['#c8102e', '#ffffff']),
  chuquisaca: flag('chuquisaca'),
  laPaz: flag(['#c8102e', '#2e9e7a']),
  bolivia: flag(BOLIVIA),
  cochabamba: flag(['#8ec5ec']),
  santaCruz: flag(['#2e7d4f', '#ffffff', '#2e7d4f']),
  pando: flag(['#ffffff', '#2e7d4f']),
  potosi: flag('potosi'),
  beni: flag(['#2e7d4f']),
  usa: flag('usa'),
  brazil: flag('brazil'),
};
/** A pennant of the garland, in one color. */
const pennant = (color: string): Piece =>
  `<path d="M-8-1H8L0 14Z" fill="${color}" stroke="#c9c9c9" stroke-width=".7"/>`;
/** A light bulb of the garland. */
const bulb = (color: string): Piece =>
  `<g><rect x="-2.5" y="-2" width="5" height="5" fill="#777"/><ellipse cy="8" rx="4.5" ry="6.5" fill="${color}" stroke="#c9c9c9" stroke-width=".8"/></g>`;

/** A piece placed on the loader's 200 x 175 drawing (logo centered at 100,100, radius 44). */
interface Placed {
  piece: Piece;
  x: number;
  y: number;
  scale?: number;
  rotate?: number;
}

export interface SeasonArt {
  /** Around (or on) the loader's logo. */
  loader: Placed[];
  /** Hung in turn on the garland. */
  garland: Piece[];
  /** Thrown by the animation; `burst` adds fireworks, `rise` sends the pieces up. */
  celebration: { pieces: Piece[]; fireworks?: string[]; rise?: boolean };
}

const around = (pieces: Piece[], scales = [1, 1, 0.8, 0.8]): Placed[] => {
  const spots = [
    [34, 52],
    [166, 46],
    [160, 140],
    [40, 140],
  ];
  return pieces.map((piece, i) => ({
    piece,
    x: spots[i % 4][0],
    y: spots[i % 4][1],
    scale: scales[i % 4],
  }));
};
/** A department or country day: its flag by the logo, pennants in its colors. */
const civic = (flagPiece: Piece, colors: string[], extra: Piece[] = []): SeasonArt => ({
  loader: [{ piece: flagPiece, x: 160, y: 46 }, ...around(extra).slice(0, 0)],
  garland: colors.map(pennant),
  celebration: { pieces: [flagPiece, ...colors.map(confetti), ...colors.map(confetti)] },
});

const NEW_YEAR_FIREWORKS = [GOLD, '#f5d06f', '#ffffff', '#e8b13a', '#c0c0c0'];

export const SEASON_ART: Record<SeasonKey, SeasonArt> = {
  newYear: {
    loader: [
      { piece: firework(GOLD), x: 34, y: 50 },
      { piece: firework(GOLD), x: 168, y: 42 },
      { piece: firework('#999'), x: 176, y: 102, scale: 0.6 },
      { piece: champagne, x: 44, y: 146, rotate: 14 },
      { piece: champagne, x: 156, y: 146, rotate: -14 },
    ],
    garland: [bulb(GOLD), bulb('#ffffff'), bulb('#e8b13a'), bulb('#d9d9d9')],
    celebration: { pieces: [champagne, champagne, star(GOLD)], fireworks: NEW_YEAR_FIREWORKS },
  },
  alasitas: {
    loader: [
      { piece: chullo, x: 100, y: 44, scale: 0.9 },
      { piece: bill, x: 30, y: 50, rotate: -15 },
      { piece: bill, x: 36, y: 132, rotate: 10 },
      { piece: ekeko, x: 166, y: 128 },
      { piece: bill, x: 170, y: 44, rotate: 12 },
    ],
    garland: [bill, bill],
    celebration: { pieces: [bill, bill, bill, ekeko, coin] },
  },
  carnival: {
    loader: [
      { piece: balloon('#e63946'), x: 34, y: 48 },
      { piece: balloon('#2a9d8f'), x: 168, y: 40 },
      { piece: balloon('#e9c46a'), x: 150, y: 54, scale: 0.8 },
      { piece: serpentine('#e63946'), x: 22, y: 112 },
      { piece: serpentine('#2a9d8f'), x: 178, y: 112 },
      { piece: foamCan, x: 160, y: 146 },
      { piece: mask('#9b5de5'), x: 40, y: 146 },
      { piece: confetti('#9b5de5'), x: 60, y: 20 },
      { piece: confetti('#f4a261'), x: 132, y: 16, rotate: 40 },
    ],
    garland: ['#e63946', '#f4a261', '#2a9d8f', '#457b9d', '#e9c46a', '#9b5de5'].map(pennant),
    celebration: {
      pieces: [
        balloon('#e63946'),
        balloon('#2a9d8f'),
        balloon('#e9c46a'),
        foamCan,
        mask('#9b5de5'),
        mask('#e63946'),
        serpentine('#9b5de5'),
        serpentine('#f4a261'),
        ...['#e63946', '#f4a261', '#2a9d8f', '#457b9d', '#e9c46a', '#9b5de5'].map(confetti),
      ],
    },
  },
  chineseNewYear: {
    loader: around([lantern, lantern, coin, coin]),
    garland: [lantern],
    celebration: { pieces: [lantern, coin, coin], fireworks: ['#d62828', GOLD] },
  },
  oruro: civic(FLAGS.oruro, ['#9b1b1f']),
  valentine: {
    loader: around([heart('#e63946'), heart('#f28482'), heart('#e63946')], [1.3, 1, 0.8]),
    garland: [heart('#e63946'), heart('#f28482')],
    celebration: { pieces: [heart('#e63946'), heart('#f28482'), heart('#ffafcc')], rise: true },
  },
  womensDay: {
    loader: around([flower('#9b5de5'), flower('#c77dff'), flower('#9b5de5')], [1.1, 0.9, 0.7]),
    garland: [flower('#9b5de5'), flower('#c77dff')],
    celebration: { pieces: [flower('#9b5de5'), flower('#c77dff'), heart('#9b5de5')], rise: true },
  },
  fathersDay: {
    loader: [
      { piece: mustache, x: 160, y: 46 },
      { piece: tie, x: 100, y: 152 },
    ],
    garland: [bulb('#264653'), bulb('#2a9d8f'), bulb('#e9c46a')],
    celebration: { pieces: [mustache, tie, necktie, star('#2a9d8f')] },
  },
  easter: {
    loader: around([egg, egg, egg], [1, 0.8, 0.7]),
    garland: [egg],
    celebration: { pieces: [egg, egg, flower('#ffafcc')] },
  },
  childrensDay: {
    loader: [
      { piece: balloon('#f15bb5'), x: 34, y: 46 },
      { piece: balloon('#00bbf9'), x: 168, y: 38 },
      { piece: balloon('#fee440'), x: 150, y: 54, scale: 0.8 },
      { piece: car, x: 40, y: 142 },
      { piece: ball, x: 162, y: 142 },
    ],
    garland: ['#f15bb5', '#00bbf9', '#fee440', '#00f5d4'].map(balloon),
    celebration: { pieces: [balloon('#f15bb5'), balloon('#00bbf9'), car, ball, gift], rise: true },
  },
  tarija: civic(FLAGS.tarija, ['#c8102e', '#ffffff']),
  laborDay: {
    loader: [
      { piece: hardHat, x: 40, y: 50 },
      { piece: book, x: 162, y: 46 },
      { piece: necktie, x: 160, y: 138 },
    ],
    garland: [hardHat, book, necktie],
    celebration: { pieces: [hardHat, book, necktie] },
  },
  bitcoinPizza: {
    loader: [
      { piece: pizza, x: 160, y: 46, rotate: 15 },
      { piece: bitcoin, x: 40, y: 140 },
    ],
    garland: [bitcoin],
    celebration: { pieces: [pizza, bitcoin, bitcoin] },
  },
  wallStreet: {
    loader: [
      { piece: candle(true, 12), x: 22, y: 128 },
      { piece: candle(false, 10), x: 38, y: 118 },
      { piece: candle(true, 18), x: 160, y: 120 },
      { piece: candle(true, 22), x: 178, y: 104 },
      { piece: bull, x: 34, y: 46, scale: 1.2 },
      { piece: bear, x: 168, y: 46, scale: 1.2 },
      { piece: dollar, x: 100, y: 18, rotate: -6, scale: 0.8 },
    ],
    garland: [bull, candle(true), dollar, bear, candle(false), dollar],
    celebration: { pieces: [bull, bear, candle(true), candle(false), dollar, dollar] },
  },
  fibonacci: {
    loader: [
      { piece: spiral, x: 34, y: 48, scale: 1.2 },
      { piece: fibLevels, x: 168, y: 46 },
      { piece: golden, x: 166, y: 140 },
      { piece: spiral, x: 34, y: 140, rotate: 180, scale: 0.8 },
    ],
    garland: [spiral, golden, fibLevels],
    celebration: { pieces: [spiral, golden, fibLevels, spiral] },
  },
  chuquisaca: civic(FLAGS.chuquisaca, ['#ffffff', '#c8102e']),
  mothersDay: {
    loader: around([flower('#f28482'), heart('#e63946'), flower('#ffafcc')], [1.1, 1.1, 0.7]),
    garland: [flower('#f28482'), flower('#ffafcc')],
    celebration: { pieces: [flower('#f28482'), flower('#ffafcc'), heart('#e63946')], rise: true },
  },
  teachersDay: {
    loader: [
      { piece: board, x: 40, y: 50 },
      { piece: apple, x: 160, y: 46 },
      { piece: books, x: 40, y: 140 },
      { piece: pencil, x: 160, y: 138 },
    ],
    // Books and small blackboards hang on the garland, no apples (Cris, 2026-12-29).
    garland: [book, board],
    celebration: { pieces: [apple, pencil, book, board] },
  },
  july4: {
    loader: [
      { piece: firework('#b22234'), x: 34, y: 50 },
      { piece: firework('#3c3b6e'), x: 168, y: 42 },
      { piece: FLAGS.usa, x: 160, y: 138 },
      { piece: star('#b22234'), x: 40, y: 140 },
    ],
    garland: [star('#b22234'), star('#3c3b6e')],
    celebration: {
      pieces: [star('#b22234'), star('#3c3b6e'), FLAGS.usa],
      fireworks: ['#b22234', '#ffffff', '#3c3b6e'],
    },
  },
  laPaz: civic(FLAGS.laPaz, ['#c8102e', '#2e9e7a']),
  bolivia: civic(FLAGS.bolivia, BOLIVIA),
  flagDay: civic(FLAGS.bolivia, BOLIVIA),
  brazil: civic(FLAGS.brazil, ['#009c3b', '#ffdf00', '#002776']),
  cochabamba: civic(FLAGS.cochabamba, ['#8ec5ec']),
  spring: {
    loader: [
      { piece: flower('#ffafcc'), x: 34, y: 50, scale: 1.1 },
      { piece: partyHat.replace('#9b5de5', '#222'), x: 160, y: 44, scale: 0.9 },
      { piece: flower('#ffd166'), x: 50, y: 140, scale: 0.8 },
      { piece: book, x: 160, y: 140, scale: 0.8 },
    ],
    garland: [flower('#ffafcc'), flower('#ffd166'), flower('#90e0ef')],
    celebration: {
      pieces: [flower('#ffafcc'), flower('#ffd166'), flower('#90e0ef'), book],
      rise: true,
    },
  },
  santaCruz: {
    loader: [
      { piece: FLAGS.santaCruz, x: 40, y: 46 },
      { piece: FLAGS.pando, x: 160, y: 46 },
    ],
    garland: ['#2e7d4f', '#ffffff'].map(pennant),
    celebration: {
      pieces: [FLAGS.santaCruz, FLAGS.pando, confetti('#2e7d4f'), confetti('#ffffff')],
    },
  },
  bolivianWomen: {
    loader: around(
      [flower('#d52b1e', '#f9e300'), flower('#007934', '#f9e300'), flower('#f9e300', '#d52b1e')],
      [1.1, 1, 0.7],
    ),
    garland: [
      flower('#d52b1e', '#f9e300'),
      flower('#f9e300', '#d52b1e'),
      flower('#007934', '#f9e300'),
    ],
    celebration: {
      pieces: [
        flower('#d52b1e', '#f9e300'),
        flower('#f9e300', '#d52b1e'),
        flower('#007934', '#f9e300'),
      ],
      rise: true,
    },
  },
  halloween: {
    loader: [
      { piece: bat, x: 34, y: 40 },
      { piece: bat, x: 164, y: 30, scale: 0.8 },
      { piece: pumpkin, x: 160, y: 140 },
    ],
    garland: [bulb('#f77f00'), bulb('#7b2cbf'), bulb('#2b2b2b')],
    celebration: { pieces: [bat, bat, pumpkin], rise: true },
  },
  potosi: civic(FLAGS.potosi, ['#c8102e', '#ffffff']),
  beni: civic(FLAGS.beni, ['#2e7d4f']),
  mensDay: {
    loader: [{ piece: mustache, x: 160, y: 46 }],
    garland: [bulb('#1d3557'), bulb('#457b9d')],
    celebration: { pieces: [mustache, necktie, tie] },
  },
  thanksgiving: {
    loader: [
      { piece: leaf('#d00000'), x: 34, y: 44 },
      { piece: leaf('#e85d04'), x: 166, y: 42 },
      { piece: leaf('#f48c06'), x: 40, y: 138 },
      { piece: turkey, x: 160, y: 138 },
    ],
    garland: [leaf('#d00000'), leaf('#e85d04'), leaf('#faa307')],
    celebration: { pieces: [leaf('#d00000'), leaf('#e85d04'), leaf('#faa307'), turkey] },
  },
  christmas: {
    loader: [
      { piece: santaHat, x: 100, y: 58 },
      { piece: snow, x: 24, y: 30, scale: 0.6 },
      { piece: snow, x: 176, y: 34, scale: 0.6 },
      { piece: snow, x: 30, y: 120, scale: 0.5 },
      { piece: snow, x: 172, y: 126, scale: 0.5 },
    ],
    garland: [bulb('#c1121f'), bulb('#2d6a4f'), bulb(GOLD), bulb('#ffffff')],
    celebration: { pieces: [snow, snow, snow, star(GOLD), gift] },
  },
  birthday: {
    loader: [
      { piece: partyHat, x: 106, y: 40 },
      { piece: gift, x: 40, y: 140 },
      { piece: balloon('#f15bb5'), x: 34, y: 48 },
      { piece: balloon('#00bbf9'), x: 168, y: 46 },
      { piece: confetti('#fee440'), x: 160, y: 140, rotate: 30 },
    ],
    garland: ['#f15bb5', '#00bbf9', '#fee440', '#9b5de5'].map(pennant),
    celebration: {
      pieces: [
        gift,
        partyHat,
        balloon('#f15bb5'),
        balloon('#00bbf9'),
        ...['#f15bb5', '#00bbf9', '#fee440', '#9b5de5'].map(confetti),
      ],
    },
  },
};

/**
 * The art of the seasons on at once, main one first (Cris, 2026-12-29: combine them). On a
 * birthday the party hat goes on the other date's art; two dates add the second one's first
 * piece above the logo. The garland alternates both, the animation throws both.
 */
export function seasonArt(keys: SeasonKey[]): SeasonArt {
  const [main, other] = keys.map((key) => SEASON_ART[key]);
  if (!other) {
    return main;
  }
  const [lead, extra] = keys[0] === 'birthday' ? [other, main] : [main, other];
  const topTaken = lead.loader.some((p) => p.x === 100);
  const accent: Placed =
    keys[0] === 'birthday'
      ? { ...main.loader[0], ...(topTaken ? { x: 168, y: 104, scale: 0.7 } : {}) }
      : {
          piece: extra.celebration.pieces[0],
          x: topTaken ? 24 : 100,
          y: topTaken ? 100 : 22,
          scale: 0.7,
        };
  const garland: Piece[] = [];
  for (let i = 0; i < Math.max(lead.garland.length, extra.garland.length, 2); i++) {
    garland.push(lead.garland[i % lead.garland.length], extra.garland[i % extra.garland.length]);
  }
  return {
    loader: [...lead.loader, accent],
    garland,
    celebration: {
      pieces: [...main.celebration.pieces, ...other.celebration.pieces],
      fireworks: main.celebration.fireworks ?? other.celebration.fireworks,
      rise: !!main.celebration.rise && !!other.celebration.rise,
    },
  };
}

/** The loader's decoration as one SVG (200 x 175, drawn over the logo). */
export function loaderSvg(art: SeasonArt): string {
  const placed = art.loader
    .map(
      (p) =>
        `<g transform="translate(${p.x} ${p.y}) rotate(${p.rotate ?? 0}) scale(${p.scale ?? 1})"><g class="piece">${p.piece}</g></g>`,
    )
    .join('');
  return `<svg viewBox="0 0 200 175" aria-hidden="true">${placed}</svg>`;
}

/** The garland of a season: a 30 px tile per piece on a sagging wire, repeated by `SeasonGarland`. */
export function garlandTile(art: SeasonArt): { width: number; svg: string } {
  const pieces = art.garland;
  // An even number of sags per tile so the wire meets itself; at least four pieces.
  const count = Math.max(4, pieces.length % 2 ? pieces.length * 2 : pieces.length);
  const width = count * 30;
  let wire = 'M0 3';
  for (let i = 0; i < count / 2; i++) {
    wire += `Q${i * 60 + 30} ${i % 2 === 0 ? 15 : -9} ${i * 60 + 60} 3`;
  }
  const hung = Array.from({ length: count }, (_, i) => {
    const x = i * 30 + 15;
    const t = (x % 60) / 60;
    const ctrl = Math.floor(x / 60) % 2 === 0 ? 15 : -9;
    const y = 3 + 2 * t * (1 - t) * (ctrl - 3);
    return `<g transform="translate(${x} ${y.toFixed(1)}) scale(0.5)"><g transform="translate(0 12)">${pieces[i % pieces.length]}</g></g>`;
  }).join('');
  return {
    width,
    svg: `<path d="${wire}" fill="none" stroke="var(--color-border)" stroke-width="1.2"/>${hung}`,
  };
}

const GREYS = new Set([
  '#fff',
  '#ffffff',
  '#666',
  '#555',
  '#999',
  '#333',
  '#222',
  '#777',
  '#ddd',
  '#bbb',
]);
/** The bright colors of some pieces (for fireworks and lights), greys and browns left out. */
export function pieceColors(pieces: readonly string[], max = 6): string[] {
  const found = [...pieces.join(' ').matchAll(/fill="(#[0-9a-fA-F]{3,6})"/g)].map((m) =>
    m[1].toLowerCase(),
  );
  return [...new Set(found)]
    .filter((c) => !GREYS.has(c) && !/^#(3a2e2a|6b4226)$/.test(c))
    .slice(0, max);
}
