import { SeasonKey } from '../../core/season/season';
import { SEASON_ART, pieceColors, seasonArt } from './season-art';

// The season's animation drawn on a canvas (Cris, 2026-12-29: "más vistosa"). A burst of the
// date's pieces from the tapped button, the date's own scene (a countdown and fireworks, a
// waving flag, hearts forming a heart, snow and a sleigh...) and the greeting in gold letters,
// "te desea INDAB" under it. Drawing only: `SeasonCelebration` runs the frames.

/** The scenes: special ones for some dates, a big piece with rays for the rest. */
export type SceneKind =
  'newYear' | 'wallStreet' | 'birthday' | 'flag' | 'hearts' | 'bats' | 'snow' | 'spiral' | 'pop';

export interface SceneSpec {
  kind: SceneKind;
  /** The piece shown big ('pop', 'bats', 'snow'), or the flag ('flag'): index in the pieces. */
  piece?: number;
  /** Confetti from both lower corners too. */
  sides?: boolean;
  /** Fireworks in the date's colors too. */
  fireworks?: boolean;
}

/** Each date's scene (the prototype Cris approved on 2026-12-29). */
export const SCENES: Record<SeasonKey, SceneSpec> = {
  birthday: { kind: 'birthday', sides: true },
  newYear: { kind: 'newYear' },
  alasitas: { kind: 'pop', piece: 3, sides: true },
  carnival: { kind: 'pop', piece: 4, sides: true },
  chineseNewYear: { kind: 'pop', piece: 0, fireworks: true },
  oruro: { kind: 'flag' },
  valentine: { kind: 'hearts' },
  womensDay: { kind: 'pop', piece: 0 },
  fathersDay: { kind: 'pop', piece: 1 },
  easter: { kind: 'pop', piece: 0 },
  childrensDay: { kind: 'pop', piece: 2, sides: true },
  tarija: { kind: 'flag' },
  laborDay: { kind: 'pop', piece: 0 },
  wallStreet: { kind: 'wallStreet' },
  bitcoinPizza: { kind: 'pop', piece: 0 },
  chuquisaca: { kind: 'flag' },
  mothersDay: { kind: 'pop', piece: 0 },
  teachersDay: { kind: 'pop', piece: 3 },
  july4: { kind: 'flag', piece: 2 },
  laPaz: { kind: 'flag' },
  bolivia: { kind: 'flag' },
  flagDay: { kind: 'flag' },
  brazil: { kind: 'flag' },
  cochabamba: { kind: 'flag' },
  spring: { kind: 'pop', piece: 0 },
  santaCruz: { kind: 'flag' },
  bolivianWomen: { kind: 'pop', piece: 0 },
  halloween: { kind: 'bats', piece: 2 },
  potosi: { kind: 'flag' },
  beni: { kind: 'flag' },
  mensDay: { kind: 'pop', piece: 2 },
  fibonacci: { kind: 'spiral' },
  thanksgiving: { kind: 'pop', piece: 3 },
  christmas: { kind: 'snow', piece: 4 },
};

/** The greeting split for the gold letters: "FELIZ" over "2027", then "te desea INDAB". */
export interface SceneTitle {
  kicker: string;
  main: string;
  sub?: string;
  /** Before the brand: "te desea" (es), "from" (en), "te deseja" (pt). */
  signature: string;
}

export interface SceneSetup {
  keys: SeasonKey[];
  title: SceneTitle;
  /** The tapped button's centre in CSS px, where the burst starts. */
  origin: { x: number; y: number };
  /** The canvas size in CSS px. */
  width: number;
  height: number;
  /** Reduced motion: only the greeting, still. */
  still?: boolean;
}

/** How long the animation lasts, in seconds. */
export const SCENE_SECONDS = 6;

const FONT_FILES = [
  {
    family: 'INDAB Playfair',
    url: '/fonts/playfair-display-800-italic.woff2',
    style: 'italic',
    weight: '800',
  },
  { family: 'INDAB Cinzel', url: '/fonts/cinzel-600.woff2', style: 'normal', weight: '600' },
] as const;
const SERIF = '"INDAB Playfair", Georgia, "Times New Roman", serif';
const CAPS = '"INDAB Cinzel", Georgia, serif';

let fontsLoading: Promise<void> | undefined;
/** The greeting's two fonts, fetched the first time the animation plays (never before). */
export function loadSceneFonts(): Promise<void> {
  fontsLoading ??= Promise.all(
    FONT_FILES.map(async (f) => {
      const face = new FontFace(f.family, `url(${f.url}) format('woff2')`, {
        style: f.style,
        weight: f.weight,
      });
      document.fonts.add(await face.load());
    }),
  )
    .then(() => undefined)
    // Without them the greeting falls back to Georgia; never block the animation.
    .catch(() => undefined);
  return fontsLoading;
}

/** One of our constant SVG pieces as an image, `size` px across. */
export function pieceImage(svg: string, size = 176): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image(size, size);
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src =
      'data:image/svg+xml;charset=utf-8,' +
      encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="-22 -22 44 44">${svg}</svg>`,
      );
  });
}

/** A seeded random generator, so each run of a date looks alike. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const ease = (t: number) => 1 - Math.pow(1 - t, 3);
const back = (t: number) => 1 + 2.70158 * Math.pow(t - 1, 3) + 1.70158 * Math.pow(t - 1, 2);

interface Flying {
  t0: number;
  x0: number;
  y0: number;
  vx: number;
  vy: number;
  image: HTMLImageElement | null;
  size: number;
  rot: number;
  spin: number;
  flip: number;
  color: string;
}
interface Rocket {
  t0: number;
  x: number;
  y: number;
  sparks: { vx: number; vy: number; color: string }[];
}

const CONFETTI = ['#f4c542', '#ff5d8f', '#4cc9f0', '#80ed99', '#c77dff'];

/** Draws one run of the animation; `render(t)` paints the frame at `t` seconds. */
export class SeasonScene {
  private readonly c: CanvasRenderingContext2D;
  private readonly spec: SceneSpec;
  /** Logical size: CSS px scaled so the scene fits the window's height. */
  private readonly W: number;
  private readonly H: number;
  private readonly k: number;
  private readonly ox: number;
  private readonly oy: number;
  private readonly colors: string[];
  private readonly rise: boolean;
  private cannon: Flying[] = [];
  private sides: Flying[] = [];
  private rockets: Rocket[] = [];
  private dollars: Flying[] = [];
  private readonly word: HTMLCanvasElement;
  private readonly wordShine: HTMLCanvasElement;
  private wordSize = 0;

  private constructor(
    canvas: HTMLCanvasElement,
    private readonly setup: SceneSetup,
    private readonly pieces: HTMLImageElement[],
    private readonly hero: HTMLImageElement | null,
    private readonly bull: HTMLImageElement | null,
    private readonly bear: HTMLImageElement | null,
    private readonly dpr: number,
  ) {
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No 2D canvas');
    this.c = context;
    this.spec = SCENES[setup.keys[0]];
    this.k = clamp(setup.height / 852, 0.7, 1.3);
    this.W = setup.width / this.k;
    this.H = setup.height / this.k;
    this.ox = setup.origin.x / this.k;
    this.oy = setup.origin.y / this.k;
    const art = seasonArt(setup.keys).celebration;
    this.colors = art.fireworks?.length ? art.fireworks : pieceColors(art.pieces);
    if (!this.colors.length) this.colors = ['#f6c453', '#ffffff'];
    this.rise = !!art.rise;
    this.word = document.createElement('canvas');
    this.wordShine = document.createElement('canvas');
    this.build();
  }

  /** Loads the date's pieces and fonts, then returns a scene ready to draw on `canvas`. */
  static async create(canvas: HTMLCanvasElement, setup: SceneSetup): Promise<SeasonScene> {
    const art = seasonArt(setup.keys).celebration;
    const spec = SCENES[setup.keys[0]];
    const own = SEASON_ART[setup.keys[0]].celebration.pieces;
    const heroPiece =
      spec.kind === 'pop' || spec.kind === 'bats' || spec.kind === 'snow' || spec.kind === 'flag'
        ? own[spec.piece ?? 0]
        : null;
    const wall = SEASON_ART.wallStreet.celebration.pieces;
    const [pieces, hero, bull, bear] = await Promise.all([
      Promise.all(art.pieces.map((p) => pieceImage(p))),
      heroPiece ? pieceImage(heroPiece, spec.kind === 'flag' ? 176 : 440) : null,
      spec.kind === 'wallStreet' ? pieceImage(wall[0], 320) : null,
      spec.kind === 'wallStreet' ? pieceImage(wall[1], 320) : null,
      loadSceneFonts(),
    ]);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(setup.width * dpr);
    canvas.height = Math.round(setup.height * dpr);
    return new SeasonScene(canvas, setup, pieces, hero, bull, bear, dpr);
  }

  /** Paints the frame at `t` seconds (0 to `SCENE_SECONDS`). */
  render(t: number): void {
    const c = this.c;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, c.canvas.width, c.canvas.height);
    c.setTransform(this.dpr * this.k, 0, 0, this.dpr * this.k, 0, 0);
    const kind = this.spec.kind;
    const loud = kind === 'newYear' || kind === 'wallStreet' || kind === 'birthday';
    // A darker veil for the quieter scenes, so the gold letters stand out on the page.
    const dim = clamp((t - 0.25) / 0.4) * (1 - clamp((t - 5.4) / 0.5));
    c.fillStyle = `rgba(5,6,12,${(loud ? 0.62 : 0.8) * dim})`;
    c.fillRect(0, 0, this.W, this.H);
    if (this.setup.still) {
      this.greeting(t, 0, true);
      return;
    }
    this.flash(t);
    switch (kind) {
      case 'newYear':
        this.countdown(t);
        this.fireworks(t);
        break;
      case 'wallStreet':
        this.wallStreet(t);
        break;
      case 'birthday':
        this.cake(t);
        break;
      case 'flag':
        this.fireworks(t);
        this.flag(t);
        break;
      case 'hearts':
        this.hearts(t);
        break;
      case 'bats':
        this.bats(t);
        break;
      case 'snow':
        this.snow(t);
        break;
      case 'spiral':
        this.spiral(t);
        break;
      default:
        this.pop(t);
    }
    if (this.spec.fireworks) this.fireworks(t);
    this.flyers(t);
    this.greeting(
      t,
      kind === 'newYear' ? 3 : kind === 'wallStreet' ? 3.3 : kind === 'birthday' ? 2.9 : 1.5,
    );
  }

  /** The vertical place of the prototype's 852 px tall phone, on this window. */
  private y(v: number): number {
    return (v * this.H) / 852;
  }

  private get cx(): number {
    return this.W / 2;
  }

  private fade(t: number, from = 5.2): number {
    return 1 - clamp((t - from) / 0.6);
  }

  private build(): void {
    const r = rng(7);
    const pick = (i: number) => this.pieces[i % this.pieces.length] ?? null;
    const spread = Math.min(1.6, this.W / 393);
    this.cannon = Array.from({ length: 46 }, (_, i) => {
      const a = ((15 + r() * 150) * Math.PI) / 180;
      const sp = (260 + r() * 520) * spread;
      return {
        t0: 0.12 + r() * 0.18,
        x0: this.ox,
        y0: this.oy + 8,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp * 0.8 - 120,
        image: pick(i),
        size: 12 + r() * 14,
        rot: r() * 6,
        spin: (r() - 0.5) * 10,
        flip: 3 + r() * 6,
        color: CONFETTI[i % 5],
      };
    });
    const sideStart = this.spec.kind === 'birthday' ? 2.75 : 1;
    this.sides = this.spec.sides
      ? [-1, 1].flatMap((side) =>
          Array.from({ length: 55 }, (_, i) => {
            const a = ((side < 0 ? -70 + r() * 40 : -140 + r() * 40) * Math.PI) / 180;
            const sp = 600 + r() * 500;
            return {
              t0: sideStart + r() * 0.15,
              x0: side < 0 ? -10 : this.W + 10,
              y0: this.H - 40,
              vx: Math.cos(a) * sp,
              vy: Math.sin(a) * sp,
              image: r() < 0.45 ? pick(i) : null,
              size: 10 + r() * 12,
              rot: r() * 6,
              spin: (r() - 0.5) * 12,
              flip: 3 + r() * 6,
              color: CONFETTI[i % 5],
            };
          }),
        )
      : [];
    const newYear = this.spec.kind === 'newYear';
    const pairs = [
      ['#ffd166', '#fff3b0'],
      ['#ff4d6d', '#ffb3c1'],
      ['#4cc9f0', '#caf0f8'],
      ['#80ed99', '#d8f3dc'],
      ['#c77dff', '#e0aaff'],
      ['#ffd166', '#ffffff'],
      ['#ff9f1c', '#ffe8d6'],
    ];
    const own = [...this.colors, '#ffffff'];
    const count = Math.round(7 * Math.max(1, Math.min(2, this.W / 600)));
    this.rockets = Array.from({ length: count }, (_, i) => {
      const x = 60 + r() * (this.W - 120);
      const y = newYear ? this.y(150 + r() * 280) : this.y(110 + r() * 220);
      const sparks = Array.from({ length: 90 }, (_, k) => {
        const a = (k / 90) * Math.PI * 2 + r() * 0.1;
        const sp = 120 + r() * 170;
        return {
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp,
          color: newYear ? pairs[i % 7][k % 2] : own[(i + (k % 2)) % own.length],
        };
      });
      return { t0: (newYear ? 2.3 : 0.9) + (i * 0.32 * 7) / count, x, y, sparks };
    });
    const bills = this.pieces.filter((_, i) => i >= 4);
    this.dollars =
      this.spec.kind === 'wallStreet'
        ? Array.from({ length: Math.round(26 * spread) }, (_, i) => ({
            t0: 1.9 + r() * 2.4,
            x0: r() * this.W,
            y0: -30,
            vx: 0,
            vy: 180 + r() * 160,
            image: bills[i % bills.length] ?? pick(i),
            size: 16 + r() * 10,
            rot: r() * 6,
            spin: (r() - 0.5) * 4,
            flip: 2 + r() * 3,
            color: '',
          }))
        : [];
  }

  private piece(
    image: HTMLImageElement,
    x: number,
    y: number,
    s: number,
    rot: number,
    flip: number,
    t: number,
  ): void {
    const c = this.c;
    c.save();
    c.translate(x, y);
    c.rotate(rot);
    const f = Math.cos(flip * t);
    c.scale(f * 0.85 + 0.15 * (Math.sign(f) || 1), 1);
    c.drawImage(image, -s, -s, s * 2, s * 2);
    c.restore();
  }

  private confetti(
    color: string,
    x: number,
    y: number,
    s: number,
    rot: number,
    flip: number,
    t: number,
  ): void {
    const c = this.c;
    c.save();
    c.translate(x, y);
    c.rotate(rot);
    c.scale(Math.cos(flip * t), 1);
    c.fillStyle = color;
    c.fillRect(-s * 0.35, -s * 0.18, s * 0.7, s * 0.36);
    c.restore();
  }

  /** Where a thrown piece is `t` seconds in: thrown out, slowed by the air, falling. */
  private ballistic(p: Flying, t: number, g = 900, drag = 1.2) {
    const dt = t - p.t0;
    if (dt < 0) return null;
    const e = (1 - Math.exp(-drag * dt)) / drag;
    return { x: p.x0 + p.vx * e, y: p.y0 + p.vy * e + 0.5 * g * dt * dt * 0.55, dt };
  }

  private flyers(t: number): void {
    const c = this.c;
    const alpha = this.fade(t);
    const throw_ = (list: Flying[], g?: number, drag?: number, big = 16) => {
      for (const p of list) {
        const q = this.ballistic(p, t, g, drag);
        if (!q || q.y > this.H + 40) continue;
        c.globalAlpha = alpha;
        if (p.image && p.size > big)
          this.piece(p.image, q.x, q.y, p.size, p.rot + p.spin * q.dt, p.flip, q.dt);
        else this.confetti(p.color, q.x, q.y, p.size * 1.45, p.rot + p.spin * q.dt, p.flip, q.dt);
      }
      c.globalAlpha = 1;
    };
    throw_(this.cannon);
    throw_(this.sides, 1100, 1.6, 0);
  }

  /** The tapped button flashes and rings. */
  private flash(t: number): void {
    if (t >= 0.7) return;
    const c = this.c;
    const p = t / 0.7;
    c.save();
    c.strokeStyle = `rgba(246,196,83,${1 - p})`;
    c.lineWidth = 6 * (1 - p) + 1;
    c.beginPath();
    c.arc(this.ox, this.oy, 14 + p * 90, 0, 7);
    c.stroke();
    const g = c.createRadialGradient(this.ox, this.oy, 0, this.ox, this.oy, 60);
    g.addColorStop(0, `rgba(255,230,150,${0.9 * (1 - p)})`);
    g.addColorStop(1, 'rgba(255,230,150,0)');
    c.fillStyle = g;
    c.beginPath();
    c.arc(this.ox, this.oy, 60, 0, 7);
    c.fill();
    c.restore();
  }

  private countdown(t: number): void {
    const c = this.c;
    const y = this.y(400);
    [3, 2, 1].forEach((n, i) => {
      const lt = t - (0.6 + i * 0.55);
      if (lt < 0 || lt > 0.55) return;
      const p = lt / 0.55;
      const s = 2.4 - 1.4 * ease(clamp(p / 0.5));
      c.save();
      c.globalAlpha = p < 0.75 ? 1 : 1 - (p - 0.75) / 0.25;
      c.translate(this.cx, y);
      c.scale(s, s);
      c.font = '900 120px Inter, Arial, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.shadowColor = '#f6c453';
      c.shadowBlur = 30;
      c.fillStyle = '#fff';
      c.fillText(String(n), 0, 0);
      c.restore();
      c.save();
      c.strokeStyle = `rgba(246,196,83,${1 - p})`;
      c.lineWidth = 4;
      c.beginPath();
      c.arc(this.cx, y, 60 + p * 160, 0, 7);
      c.stroke();
      c.restore();
    });
  }

  private fireworks(t: number): void {
    const c = this.c;
    c.save();
    c.globalCompositeOperation = 'lighter';
    c.lineCap = 'round';
    for (const r of this.rockets) {
      const up = 0.55;
      const lt = t - r.t0;
      if (lt < 0) continue;
      if (lt < up) {
        const y = this.H + 20 - (this.H + 20 - r.y) * ease(lt / up);
        c.strokeStyle = 'rgba(255,220,150,.9)';
        c.lineWidth = 2.5;
        c.beginPath();
        c.moveTo(r.x, y);
        c.lineTo(r.x, y + 40);
        c.stroke();
        continue;
      }
      const bt = lt - up;
      if (bt > 2.2) continue;
      const fade = 1 - clamp(bt / 2.2);
      if (bt < 0.15) {
        c.fillStyle = `rgba(255,255,255,${1 - bt / 0.15})`;
        c.beginPath();
        c.arc(r.x, r.y, (40 * bt) / 0.15 + 10, 0, 7);
        c.fill();
      }
      const pos = (s: { vx: number; vy: number }, dt: number) => {
        const e = (1 - Math.exp(-2.2 * dt)) / 2.2;
        return [r.x + s.vx * e, r.y + s.vy * e + 60 * dt * dt] as const;
      };
      c.lineWidth = 3.2;
      for (const s of r.sparks) {
        const [x1, y1] = pos(s, bt);
        const [x0, y0] = pos(s, Math.max(0, bt - 0.09));
        c.strokeStyle = s.color;
        c.globalAlpha = fade * (0.6 + 0.4 * Math.sin(bt * 30 + s.vx));
        c.beginPath();
        c.moveTo(x0, y0);
        c.lineTo(x1, y1);
        c.stroke();
      }
      c.globalAlpha = 1;
    }
    c.restore();
  }

  private wallStreet(t: number): void {
    const c = this.c;
    const alpha = 1 - clamp((t - 5.4) / 0.5);
    const width = Math.min(this.W - 68, 620);
    const n = 14;
    const x0 = this.cx - width / 2;
    const base = this.y(560);
    const lt = t - 0.5;
    if (lt > 0) {
      c.save();
      c.globalAlpha = alpha;
      c.strokeStyle = 'rgba(255,255,255,.08)';
      c.lineWidth = 1;
      for (let i = 0; i < 6; i++) {
        c.beginPath();
        c.moveTo(x0, base - i * 45);
        c.lineTo(x0 + width, base - i * 45);
        c.stroke();
      }
      const r = rng(3);
      let close = base - 10;
      const points: [number, number][] = [];
      for (let i = 0; i < n; i++) {
        const open = close;
        const up = r() < 0.78;
        close = open - (up ? 18 + r() * 26 : -(8 + r() * 14));
        const hi = Math.min(open, close) - 6 - r() * 10;
        const lo = Math.max(open, close) + 6 + r() * 10;
        const x = x0 + ((i + 0.5) * width) / n;
        points.push([x, close]);
        const ct = lt - i * 0.13;
        if (ct < 0) continue;
        const g = ease(clamp(ct / 0.3));
        const color = close < open ? '#26a69a' : '#ef5350';
        c.strokeStyle = color;
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(x, open + (hi - open) * g);
        c.lineTo(x, open + (lo - open) * g);
        c.stroke();
        c.fillStyle = color;
        c.fillRect(
          x - 7,
          Math.min(open, open + (close - open) * g),
          14,
          Math.abs(close - open) * g + 2,
        );
      }
      const lp = clamp((lt - 1.9) / 1);
      if (lp > 0) {
        c.strokeStyle = '#7CFFB2';
        c.shadowColor = '#2ee88a';
        c.shadowBlur = 14;
        c.lineWidth = 3;
        c.beginPath();
        const k = lp * (n - 1);
        const i0 = Math.floor(k);
        points.slice(0, i0 + 1).forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
        if (i0 < n - 1) {
          const [ax, ay] = points[i0];
          const [bx, by] = points[i0 + 1];
          c.lineTo(ax + (bx - ax) * (k - i0), ay + (by - ay) * (k - i0));
        }
        c.stroke();
      }
      c.restore();
    }
    for (const d of this.dollars) {
      const dt = t - d.t0;
      if (dt < 0 || !d.image) continue;
      const y = d.y0 + d.vy * dt;
      if (y > this.H + 40) continue;
      c.globalAlpha = alpha;
      this.piece(
        d.image,
        d.x0 + Math.sin(dt * 2 + d.x0) * 20,
        y,
        d.size,
        d.rot + d.spin * dt,
        d.flip,
        dt,
      );
      c.globalAlpha = 1;
    }
    // The bear rises, the bull charges and knocks it away.
    const ground = this.y(700);
    const bt = t - 1.4;
    if (bt > 0 && this.bear) {
      let x = this.cx + 104;
      let y = this.H + 80 - (this.H + 80 - (ground - 10)) * ease(clamp(bt / 0.6));
      let rot = 0;
      const hit = t - 2.75;
      if (hit > 0) {
        x += hit * 260;
        y += hit * hit * 900 - hit * 380;
        rot = hit * 5;
      }
      c.save();
      c.globalAlpha = alpha;
      c.translate(x, y);
      c.rotate(rot);
      c.drawImage(this.bear, -62, -62, 124, 124);
      c.restore();
    }
    const ct = t - 1.6;
    if (ct > 0 && this.bull) {
      const p = clamp(ct / 2);
      const bearX = this.cx + 104;
      const x =
        p < 0.5
          ? -120 + (bearX + 100) * ease(p * 2)
          : bearX - 20 + (this.W + 160 - bearX) * (p - 0.5) * 2;
      const y = ground - Math.abs(Math.sin(ct * 12)) * 10;
      c.save();
      c.translate(x, y);
      c.rotate(Math.sin(ct * 12) * 0.04);
      c.drawImage(this.bull, -75, -75, 150, 150);
      c.restore();
      c.save();
      for (let i = 0; i < 8; i++) {
        const dt = (ct * 1.4 + i * 0.12) % 0.9;
        c.globalAlpha = 0.35 * (1 - dt / 0.9);
        c.fillStyle = '#c9b79c';
        c.beginPath();
        c.arc(x - 60 - dt * 80, y + 55 - dt * 20, 6 + dt * 18, 0, 7);
        c.fill();
      }
      c.restore();
    }
  }

  private roundRect(x: number, y: number, w: number, h: number, r: number): void {
    const c = this.c;
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  private cake(t: number): void {
    const c = this.c;
    const lt = t - 0.55;
    if (lt < 0) return;
    const s = back(clamp(lt / 0.6));
    c.save();
    c.globalAlpha = 1 - clamp((t - 5.4) / 0.5);
    c.translate(this.cx, this.y(560));
    c.scale(s, s);
    c.fillStyle = '#f1f1f1';
    c.beginPath();
    c.ellipse(0, 92, 130, 16, 0, 0, 7);
    c.fill();
    const tier = (y: number, w: number, h: number, color: string) => {
      c.fillStyle = color;
      this.roundRect(-w / 2, y, w, h, 10);
      c.fill();
      c.fillStyle = '#fff5f8';
      c.beginPath();
      c.moveTo(-w / 2, y + 8);
      for (let i = 0; i <= 8; i++) {
        const x = -w / 2 + (i * w) / 8;
        c.quadraticCurveTo(x - w / 16, y + 18 + (i % 2) * 10, x, y + 8);
      }
      c.lineTo(w / 2, y);
      c.lineTo(-w / 2, y);
      c.fill();
      this.roundRect(-w / 2, y, w, 12, 8);
      c.fill();
    };
    tier(20, 220, 70, '#f48fb1');
    tier(-40, 150, 62, '#ce93d8');
    c.fillStyle = '#ffd166';
    for (let i = 0; i < 9; i++) {
      c.beginPath();
      c.arc(-95 + i * 24, 60, 3.5, 0, 7);
      c.fill();
    }
    for (let i = 0; i < 3; i++) {
      const x = -40 + i * 40;
      c.fillStyle = ['#4cc9f0', '#ffd166', '#80ed99'][i];
      c.fillRect(x - 5, -88, 10, 48);
      c.strokeStyle = 'rgba(255,255,255,.7)';
      c.lineWidth = 2;
      for (let k = 0; k < 4; k++) {
        c.beginPath();
        c.moveTo(x - 5, -80 + k * 12);
        c.lineTo(x + 5, -86 + k * 12);
        c.stroke();
      }
      // The candles burn, then blow out with a puff of smoke.
      const out = clamp((t - 2.45) / 0.25);
      if (out < 1) {
        const fl = 1 + Math.sin(t * 25 + i) * 0.12;
        c.save();
        c.translate(x, -96);
        c.scale((1 - out) * fl, (1 - out) * (1.1 - 0.1 * fl));
        const g = c.createRadialGradient(0, 0, 0, 0, 0, 22);
        g.addColorStop(0, 'rgba(255,220,120,.9)');
        g.addColorStop(1, 'rgba(255,180,60,0)');
        c.fillStyle = g;
        c.beginPath();
        c.arc(0, 0, 22, 0, 7);
        c.fill();
        c.fillStyle = '#ffb703';
        c.beginPath();
        c.moveTo(0, -16);
        c.quadraticCurveTo(9, -2, 0, 6);
        c.quadraticCurveTo(-9, -2, 0, -16);
        c.fill();
        c.restore();
      }
      const sm = t - 2.55;
      if (sm > 0 && sm < 1.8) {
        for (let k = 0; k < 4; k++) {
          const st = sm - k * 0.15;
          if (st < 0) continue;
          c.fillStyle = `rgba(200,200,210,${0.5 * (1 - st / 1.8)})`;
          c.beginPath();
          c.arc(x + Math.sin(st * 4 + k) * 8, -104 - st * 70, 5 + st * 10, 0, 7);
          c.fill();
        }
      }
    }
    c.restore();
  }

  private heroY(): number {
    return this.y(540);
  }

  /** Light rays and a glow behind the big piece. */
  private rays(t: number, start: number, color: string): void {
    const lt = t - start;
    if (lt < 0) return;
    const c = this.c;
    const a = clamp(lt / 0.5) * (1 - clamp((t - 5.2) / 0.6));
    const y = this.heroY();
    c.save();
    c.translate(this.cx, y);
    c.rotate(lt * 0.4);
    c.globalAlpha = a * 0.35;
    for (let i = 0; i < 14; i++) {
      c.rotate((Math.PI * 2) / 14);
      const g = c.createLinearGradient(0, 0, 0, -260);
      g.addColorStop(0, color);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(-10, 0);
      c.lineTo(-34, -260);
      c.lineTo(34, -260);
      c.lineTo(10, 0);
      c.fill();
    }
    c.restore();
    this.glow(a * 0.6, color, 140);
  }

  private glow(alpha: number, color: string, radius: number): void {
    const c = this.c;
    const y = this.heroY();
    c.save();
    c.globalAlpha = alpha;
    const g = c.createRadialGradient(this.cx, y, 0, this.cx, y, radius);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g;
    c.beginPath();
    c.arc(this.cx, y, radius, 0, 7);
    c.fill();
    c.restore();
  }

  /** The date's piece pops in big and bobs. */
  private center(t: number): void {
    const lt = t - 0.45;
    if (lt < 0 || !this.hero) return;
    const c = this.c;
    const k = back(clamp(lt / 0.6));
    c.save();
    c.globalAlpha = this.fade(t);
    c.translate(this.cx, this.heroY() + Math.sin(t * 2.4) * 6);
    c.rotate(Math.sin(t * 1.8) * 0.06);
    c.shadowColor = 'rgba(0,0,0,.5)';
    c.shadowBlur = 20;
    c.drawImage(this.hero, -90 * k, -90 * k, 180 * k, 180 * k);
    c.restore();
  }

  private pop(t: number): void {
    const c = this.c;
    this.rays(t, 0.4, this.colors[0]);
    this.center(t);
    const y = this.heroY();
    const alpha = this.fade(t);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + t * 0.9;
      const rad = 130 + 10 * Math.sin(t * 3 + i);
      const p = ease(clamp((t - 0.8 - i * 0.05) / 0.6));
      if (!p) continue;
      c.globalAlpha = alpha;
      this.piece(
        this.pieces[i % this.pieces.length],
        this.cx + Math.cos(a) * rad * p,
        y + Math.sin(a) * rad * 0.55 * p,
        16,
        a,
        0,
        0,
      );
    }
    const r = rng(21);
    const count = Math.round(24 * Math.min(2, this.W / 393));
    for (let i = 0; i < count; i++) {
      const dt = t - (1.6 + r() * 2.6);
      const x = r() * this.W;
      const speed = 150 + r() * 90;
      const size = 12 + r() * 8;
      const spin = (r() - 0.5) * 3;
      const flip = 2 + r() * 3;
      if (dt < 0) continue;
      const py = this.rise ? this.H + 30 - dt * speed : -30 + dt * speed;
      if (py < -40 || py > this.H + 40) continue;
      c.globalAlpha = 0.9 * alpha;
      this.piece(
        this.pieces[i % this.pieces.length],
        x + Math.sin(dt * 2 + i) * 16,
        py,
        size,
        dt * spin,
        flip,
        dt,
      );
    }
    c.globalAlpha = 1;
  }

  /** The date's flag waves on its pole, cloth cut from our flag piece. */
  private flag(t: number): void {
    const lt = t - 0.5;
    if (lt < 0 || !this.hero) return;
    const c = this.c;
    const scale = this.hero.width / 44;
    // The cloth of `flag()` in season-art: 34 x 24 from (5, 10) of the 44 px box.
    const [sx0, sy0, sw, sh] = [5 * scale, 10 * scale, 34 * scale, 24 * scale];
    const S = Math.min(260, this.W * 0.66);
    const SH = (S * sh) / sw;
    const k = back(clamp(lt / 0.7));
    const n = 70;
    c.save();
    c.globalAlpha = this.fade(t);
    c.translate(this.cx, this.heroY());
    c.scale(k, k);
    c.translate(-S / 2, -SH / 2);
    c.fillStyle = '#bbb';
    c.fillRect(-8, -10, 6, SH + 140);
    for (let i = 0; i < n; i++) {
      const x = i / n;
      const wave = x * 6 - t * 5;
      const dy = Math.sin(wave) * (4 + x * 16);
      c.drawImage(this.hero, sx0 + x * sw, sy0, sw / n + 1, sh, x * S, dy, S / n + 0.8, SH);
      c.fillStyle = `rgba(0,0,0,${0.11 * (1 - Math.cos(wave))})`;
      c.fillRect(x * S, dy, S / n, SH);
    }
    c.restore();
  }

  /** Hearts fly in from below and form one big beating heart. */
  private hearts(t: number): void {
    const lt = t - 0.5;
    if (lt < 0) return;
    const c = this.c;
    const alpha = this.fade(t);
    const r = rng(5);
    const beat = 1 + 0.06 * Math.max(0, Math.sin((t - 2.2) * 7));
    const y = this.heroY();
    for (let i = 0; i < 34; i++) {
      const a = (i / 34) * Math.PI * 2;
      const hx = 16 * Math.pow(Math.sin(a), 3);
      const hy = -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a));
      const tx = this.cx + hx * 8 * beat;
      const ty = y + hy * 8 * beat;
      const sx = r() * this.W;
      const sy = this.H + 60 + r() * 200;
      const p = ease(clamp((lt - i * 0.025) / 1.2));
      c.globalAlpha = alpha;
      this.piece(
        this.pieces[i % this.pieces.length],
        sx + (tx - sx) * p,
        sy + (ty - sy) * p,
        13 + 4 * Math.sin(t * 4 + i),
        Math.sin(t * 2 + i) * 0.3,
        0,
        0,
      );
    }
    c.globalAlpha = 1;
    if (lt > 1.6) this.glow(alpha * clamp((lt - 1.6) / 0.5) * 0.5, this.colors[0], 150);
  }

  /** A pumpkin with orange rays, bats flapping across. */
  private bats(t: number): void {
    this.rays(t, 0.5, '#f77f00');
    this.center(t);
    const bat = this.pieces[0];
    const c = this.c;
    const r = rng(9);
    const count = Math.round(22 * Math.min(2, this.W / 393));
    for (let i = 0; i < count; i++) {
      const t0 = 0.8 + r() * 2.2;
      const y0 = this.y(200 + r() * 500);
      const dt = t - t0;
      if (dt < 0 || dt > 2.6) continue;
      const x = -40 + ((this.W + 80) * dt) / 2.6;
      const y = y0 + Math.sin(dt * 5 + i) * 30 - dt * 60;
      c.save();
      c.globalAlpha = this.fade(t);
      c.translate(x, y);
      c.scale(1, 0.55 + 0.45 * Math.abs(Math.sin(dt * 16 + i)));
      c.drawImage(bat, -18, -18, 36, 36);
      c.restore();
    }
  }

  /** A gift with icy rays, snow falling and a sleigh crossing the sky. */
  private snow(t: number): void {
    this.rays(t, 0.5, '#9bd1ff');
    this.center(t);
    const c = this.c;
    const r = rng(13);
    const alpha = this.fade(t);
    const count = Math.round(70 * Math.min(2.5, this.W / 393));
    c.fillStyle = '#fff';
    for (let i = 0; i < count; i++) {
      const dt = t - (r() * 1.5 + 0.3);
      const x0 = r() * this.W;
      const speed = 60 + r() * 70;
      const s = 2 + r() * 3.5;
      if (dt < 0) continue;
      const y = -20 + dt * speed;
      if (y > this.H) continue;
      c.globalAlpha = 0.85 * alpha;
      c.beginPath();
      c.arc(x0 + Math.sin(dt * 1.5 + i) * 20, y, s, 0, 7);
      c.fill();
    }
    c.globalAlpha = 1;
    const st = t - 1.6;
    if (st <= 0 || st >= 2.6) return;
    const x = -80 + ((this.W + 160) * st) / 2.6;
    const y = this.y(330) - Math.sin(st * 1.2) * 60;
    c.save();
    c.translate(x, y);
    c.rotate(-0.12);
    c.fillStyle = '#8b1e1e';
    this.roundRect(-34, -10, 56, 20, 8);
    c.fill();
    c.strokeStyle = '#e8b13a';
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(-38, 12);
    c.quadraticCurveTo(-10, 18, 30, 10);
    c.stroke();
    for (let k = 0; k < 2; k++) {
      const rx = 46 + k * 26;
      c.fillStyle = '#7a4a2a';
      c.beginPath();
      c.ellipse(rx, -4, 10, 6, 0, 0, 7);
      c.fill();
      c.fillRect(rx - 6, 0, 3, 10);
      c.fillRect(rx + 4, 0, 3, 10);
      c.strokeStyle = '#7a4a2a';
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(rx + 6, -8);
      c.lineTo(rx + 10, -16);
      c.stroke();
    }
    c.fillStyle = '#e63946';
    c.beginPath();
    c.arc(82, -6, 2.5, 0, 7);
    c.fill();
    c.restore();
    c.save();
    c.fillStyle = '#ffe9a8';
    for (let k = 0; k < 14; k++) {
      c.globalAlpha = 0.7 * (1 - k / 14);
      c.beginPath();
      c.arc(
        x - 40 - k * 12,
        y + 10 + Math.sin(st * 1.2 - k * 0.05) * 8 + k * 2,
        2.5 - k * 0.12,
        0,
        7,
      );
      c.fill();
    }
    c.restore();
  }

  /** The golden spiral draws itself, then the Fibonacci levels slide in. */
  private spiral(t: number): void {
    const lt = t - 0.5;
    if (lt < 0) return;
    const c = this.c;
    const alpha = this.fade(t);
    const p = clamp(lt / 2.2);
    c.save();
    c.globalAlpha = alpha;
    c.translate(this.cx + 40, this.heroY() - 40);
    c.strokeStyle = '#f6c453';
    c.shadowColor = '#f6c453';
    c.shadowBlur = 14;
    c.lineWidth = 3;
    c.beginPath();
    const b = 0.3063;
    for (let th = 0; th <= 4 * Math.PI * p; th += 0.05) {
      const rr = 4 * Math.exp(b * th);
      const x = rr * Math.cos(th + Math.PI);
      const y = -rr * Math.sin(th + Math.PI);
      if (th) c.lineTo(x, y);
      else c.moveTo(x, y);
    }
    c.stroke();
    c.restore();
    const levels: [string, string][] = [
      ['0', '#787b86'],
      ['0.236', '#f23645'],
      ['0.382', '#ff9800'],
      ['0.5', '#4caf50'],
      ['0.618', '#089981'],
      ['1', '#2962ff'],
      ['1.618', '#9c27b0'],
    ];
    const width = Math.min(this.W - 60, 520);
    const x0 = this.cx - width / 2;
    levels.forEach(([label, color], i) => {
      const q = clamp((lt - 1.2 - i * 0.15) / 0.4);
      if (!q) return;
      const y = this.y(600) + i * 30;
      c.save();
      c.globalAlpha = alpha * q;
      c.strokeStyle = color;
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(x0, y);
      c.lineTo(x0 + width * q, y);
      c.stroke();
      c.fillStyle = color;
      c.font = '600 13px Inter, Arial, sans-serif';
      c.fillText(label, x0 + 4, y - 6);
      c.restore();
    });
  }

  /** The main word in gold, cut out once per run (`shine` paints over a copy each frame). */
  private wordImage(size: number, text: string, width: number): HTMLCanvasElement {
    const ow = Math.ceil(width + 60);
    const oh = Math.ceil(size * 1.6);
    if (this.wordSize !== size) {
      this.wordSize = size;
      for (const canvas of [this.word, this.wordShine]) {
        canvas.width = ow * this.dpr * this.k;
        canvas.height = oh * this.dpr * this.k;
      }
      const o = this.word.getContext('2d');
      if (o) {
        o.scale(this.dpr * this.k, this.dpr * this.k);
        o.font = `italic 800 ${size}px ${SERIF}`;
        o.textAlign = 'center';
        o.textBaseline = 'middle';
        const g = o.createLinearGradient(0, oh * 0.15, 0, oh * 0.85);
        g.addColorStop(0, '#fff8dc');
        g.addColorStop(0.35, '#f7d77c');
        g.addColorStop(0.5, '#c8901a');
        g.addColorStop(0.62, '#f9e3a1');
        g.addColorStop(1, '#9c6a12');
        o.fillStyle = g;
        o.fillText(text, ow / 2, oh / 2);
        o.lineWidth = 1.2;
        o.strokeStyle = 'rgba(90,55,5,.55)';
        o.strokeText(text, ow / 2, oh / 2);
      }
    }
    return this.word;
  }

  private greeting(t: number, start: number, still = false): void {
    if (t < start) return;
    const { kicker, main, sub, signature } = this.setup.title;
    const c = this.c;
    // Still (reduced motion): the finished greeting, fading in and out.
    const lt = still ? 2.6 : t - start;
    const fade = (still ? clamp(t / 0.4) : 1) * (1 - clamp((t - 5.4) / 0.5));
    if (fade <= 0) return;
    const kind = this.spec.kind;
    const cy = this.y(kind === 'newYear' ? 410 : kind === 'wallStreet' ? 165 : 215);
    const W = this.W;
    const cx = this.cx;
    c.save();
    c.globalAlpha = fade * clamp(lt / 0.5) * 0.9;
    const vignette = c.createRadialGradient(cx, cy, 0, cx, cy, 220);
    vignette.addColorStop(0, 'rgba(0,0,0,.55)');
    vignette.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = vignette;
    c.fillRect(0, cy - 220, W, 440);
    c.restore();
    // The main word: gold metal, shown by a wipe, then a shine passes over it.
    let size = main.length <= 5 ? 104 : main.length <= 8 ? 78 : 64;
    const room = Math.min(W - 44, 760);
    c.font = `italic 800 ${size}px ${SERIF}`;
    let mw = c.measureText(main).width;
    if (mw > room) {
      size = Math.floor((size * room) / mw);
      c.font = `italic 800 ${size}px ${SERIF}`;
      mw = c.measureText(main).width;
    }
    const base = this.wordImage(size, main, mw);
    const ow = Math.ceil(mw + 60);
    const oh = Math.ceil(size * 1.6);
    const shine = this.wordShine.getContext('2d');
    if (shine) {
      shine.setTransform(1, 0, 0, 1, 0, 0);
      shine.clearRect(0, 0, this.wordShine.width, this.wordShine.height);
      shine.drawImage(base, 0, 0);
      if (lt > 0.9 && !still) {
        const scale = this.dpr * this.k;
        shine.setTransform(scale, 0, 0, scale, 0, 0);
        shine.globalCompositeOperation = 'source-atop';
        const sx = -120 + (((lt - 0.9) % 2.2) / 2.2) * (ow + 240);
        const g = shine.createLinearGradient(sx - 50, 0, sx + 50, 0);
        g.addColorStop(0, 'rgba(255,255,255,0)');
        g.addColorStop(0.5, 'rgba(255,255,255,.85)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        shine.fillStyle = g;
        shine.translate(sx, oh / 2);
        shine.rotate(-0.35);
        shine.fillRect(-50, -oh, 100, oh * 2);
        shine.globalCompositeOperation = 'source-over';
      }
    }
    const reveal = ease(clamp((lt - 0.25) / 0.8));
    const grow = 1.12 - 0.12 * ease(clamp((lt - 0.25) / 0.9));
    c.save();
    c.globalAlpha = fade;
    c.translate(cx, cy + size * 0.18);
    c.scale(grow, grow);
    c.beginPath();
    c.rect(-ow / 2, -oh / 2, ow * reveal, oh);
    c.clip();
    c.shadowColor = 'rgba(0,0,0,.7)';
    c.shadowBlur = 18;
    c.shadowOffsetY = 6;
    c.drawImage(this.wordShine, -ow / 2, -oh / 2, ow, oh);
    c.shadowColor = 'rgba(246,196,83,.55)';
    c.shadowBlur = 26;
    c.shadowOffsetY = 0;
    c.globalAlpha = fade * 0.5;
    c.drawImage(this.wordShine, -ow / 2, -oh / 2, ow, oh);
    c.restore();
    // The kicker: small engraved capitals settling from wide spacing, between gold rules.
    const kt = clamp(lt / 0.6);
    const ky = cy - size * 0.62;
    c.save();
    c.globalAlpha = fade * kt;
    c.font = `600 15px ${CAPS}`;
    c.letterSpacing = `${(1 - ease(kt)) * 12 + 5}px`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = '#f3d58a';
    c.shadowColor = 'rgba(0,0,0,.6)';
    c.shadowBlur = 6;
    c.fillText(kicker.toLocaleUpperCase(), cx + 2, ky);
    const kw = c.measureText(kicker.toLocaleUpperCase()).width / 2 + 14;
    const lw = Math.max(0, Math.min(70, W / 2 - kw - 14)) * ease(clamp((lt - 0.2) / 0.6));
    c.shadowBlur = 0;
    c.strokeStyle = '#d9a93f';
    c.lineWidth = 1;
    for (const d of [-1, 1]) {
      c.beginPath();
      c.moveTo(cx + d * kw, ky);
      c.lineTo(cx + d * (kw + lw), ky);
      c.stroke();
      c.save();
      c.translate(cx + d * (kw + lw), ky);
      c.rotate(Math.PI / 4);
      c.fillStyle = '#f3d58a';
      c.fillRect(-2.5, -2.5, 5, 5);
      c.restore();
    }
    // A thin flourish under the word.
    const uw = Math.min(mw * 0.6, 180) * ease(clamp((lt - 0.8) / 0.6));
    const uy = cy + size * 0.62;
    c.strokeStyle = 'rgba(217,169,63,.9)';
    c.lineWidth = 1.2;
    c.beginPath();
    c.moveTo(cx - uw, uy);
    c.quadraticCurveTo(cx, uy + 8, cx + uw, uy);
    c.stroke();
    c.restore();
    // The second line, then "te desea INDAB".
    c.save();
    c.textBaseline = 'middle';
    c.shadowColor = 'rgba(0,0,0,.7)';
    c.shadowBlur = 8;
    let sy = uy + 30;
    if (sub) {
      c.globalAlpha = fade * clamp((lt - 1.1) / 0.5);
      c.textAlign = 'center';
      let subSize = 21;
      c.font = `italic 800 ${subSize}px ${SERIF}`;
      const sw = c.measureText(sub).width;
      if (sw > room) {
        subSize = Math.floor((subSize * room) / sw);
        c.font = `italic 800 ${subSize}px ${SERIF}`;
      }
      c.fillStyle = '#fbe7b0';
      c.fillText(sub, cx, sy - 2);
      sy += 34;
    }
    c.globalAlpha = fade * clamp((lt - (sub ? 1.5 : 1.2)) / 0.5);
    c.textAlign = 'left';
    const before = `${signature} `;
    c.font = `italic 800 20px ${SERIF}`;
    c.letterSpacing = '0px';
    const w1 = c.measureText(before).width;
    c.font = `600 19px ${CAPS}`;
    c.letterSpacing = '4px';
    const w2 = c.measureText('INDAB').width;
    const x0 = cx - (w1 + w2) / 2;
    c.font = `italic 800 20px ${SERIF}`;
    c.letterSpacing = '0px';
    c.fillStyle = '#e9e1cf';
    c.fillText(before, x0, sy);
    c.font = `600 19px ${CAPS}`;
    c.letterSpacing = '4px';
    c.fillStyle = '#f3d58a';
    c.fillText('INDAB', x0 + w1, sy);
    c.restore();
    if (still) return;
    // Sparkles round the word.
    const r = rng(11);
    for (let i = 0; i < 9; i++) {
      const x = cx + (r() - 0.5) * (mw + 40);
      const y = cy + (r() - 0.5) * size * 1.1;
      const st = lt - 1 - r() * 1.2;
      if (st < 0) continue;
      const a = Math.max(0, Math.sin(st * 3.2));
      const s = 4 + a * 7;
      c.save();
      c.globalAlpha = fade * a;
      c.translate(x, y);
      c.fillStyle = '#fff6d0';
      c.shadowColor = '#ffd66b';
      c.shadowBlur = 10;
      c.beginPath();
      for (let k = 0; k < 8; k++) {
        const rad = k % 2 ? s * 0.22 : s;
        const an = (k * Math.PI) / 4;
        c.lineTo(Math.cos(an) * rad, Math.sin(an) * rad);
      }
      c.closePath();
      c.fill();
      c.restore();
    }
  }
}
