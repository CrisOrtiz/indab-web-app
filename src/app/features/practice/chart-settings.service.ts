import { Injectable, inject, signal } from '@angular/core';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { AuthService } from '../../core/auth/auth.service';
import { FIRESTORE } from '../../core/firebase/firebase.providers';
import { ChartSettings } from '../../core/models/practice';
import { ChartAppearance, readAppearance } from './chart-appearance';
import { ChartType, isChartType } from './chart-types';
import { PaneSizes, readPaneSizes } from './chart-indicators';
import { DrawingLook, DrawingLooks, readLooks } from './drawing-style';
import { DrawingTemplate, DrawingTemplates, readTemplates } from './drawing-templates';
import { knownFavorites } from './chart-windows';
import {
  DEFAULT_INDICATORS,
  INDICATORS,
  IndicatorConfig,
  knownIndicators,
  readConfigs,
} from './indicators';
import { TOOL_GROUPS, Tool } from './replay-chart';

/** Every drawing tool that can be starred (the AI's range is not a drawing). */
const STARRABLE_TOOLS: Tool[] = TOOL_GROUPS.flatMap((group) => group.tools);
/** Kinds of drawing a look is kept for: every tool's, a horizontal line being a level. */
const LOOK_KINDS = new Set<string>([...STARRABLE_TOOLS, 'level']);

/** Only the kinds of drawing the rules take. */
function onlyKinds<T>(byKind: Readonly<Record<string, T>>): Record<string, T> {
  return Object.fromEntries(Object.entries(byKind).filter(([kind]) => LOOK_KINDS.has(kind)));
}

/**
 * Each user's chart settings (`users/{uid}/settings/chart`): the indicators they keep on and
 * how they set them up, so every practice and review opens with them. Until they change any,
 * charts show the defaults.
 */
@Injectable({ providedIn: 'root' })
export class ChartSettingsService {
  private readonly firestore = inject(FIRESTORE);
  private readonly auth = inject(AuthService);
  private readonly _indicators = signal<readonly string[] | null>(null);
  /** The user's indicators; null until loaded or while they never chose any (defaults). */
  readonly indicators = this._indicators.asReadonly();
  private readonly _news = signal(true);
  /** Whether the chart shows the economic news (on until the user switches it off). */
  readonly news = this._news.asReadonly();
  private readonly _configs = signal<Readonly<Record<string, IndicatorConfig>>>({});
  /** How the user set up indicators, by id; the ones missing are as they come. */
  readonly configs = this._configs.asReadonly();
  private readonly _appearance = signal<ChartAppearance>({});
  /** How the user wants the chart to look; empty follows the site's theme. */
  readonly appearance = this._appearance.asReadonly();
  private readonly _chartType = signal<ChartType>('candles');
  /** How Operar draws the price (candles until the user picks another type). */
  readonly chartType = this._chartType.asReadonly();
  private readonly _favoriteIndicators = signal<readonly string[]>([]);
  /** Indicators the user starred in the indicators window (Cris, 2026-12-11). */
  readonly favoriteIndicators = this._favoriteIndicators.asReadonly();
  private readonly _favoriteTools = signal<readonly Tool[]>([]);
  /** Drawing tools the user starred, shown in a bar on the chart. */
  readonly favoriteTools = this._favoriteTools.asReadonly();
  private readonly _paneSizes = signal<PaneSizes>({});
  /** How tall the user left each indicator pane, as a share of the chart (Cris, 2026-12-11). */
  readonly paneSizes = this._paneSizes.asReadonly();
  private readonly _drawingStyles = signal<DrawingLooks>({});
  /** How the user left each kind of drawing, for the next ones (Alejandro Peredo via Cris). */
  readonly drawingStyles = this._drawingStyles.asReadonly();
  private readonly _drawingTemplates = signal<DrawingTemplates>({});
  /** Looks saved under a name by kind of drawing (Alejandro Peredo via Cris, 2026-12-17). */
  readonly drawingTemplates = this._drawingTemplates.asReadonly();
  /** Whose settings were loaded (or are loading), so each user's are read once. */
  private loaded: string | null = null;

  private ref(uid: string) {
    return doc(this.firestore, 'users', uid, 'settings', 'chart');
  }

  /** Reads the signed-in user's settings, once per user. A failed read keeps the defaults. */
  async load(): Promise<void> {
    const uid = this.auth.user()?.uid ?? null;
    if (uid === this.loaded) {
      return;
    }
    this.loaded = uid;
    this._indicators.set(null);
    this._news.set(true);
    this._configs.set({});
    this._appearance.set({});
    this._chartType.set('candles');
    this._favoriteIndicators.set([]);
    this._favoriteTools.set([]);
    this._paneSizes.set({});
    this._drawingStyles.set({});
    this._drawingTemplates.set({});
    if (!uid) {
      return;
    }
    try {
      const saved = (await getDoc(this.ref(uid))).data() as Partial<ChartSettings> | undefined;
      if (this.loaded === uid && knownIndicators(saved?.indicators)) {
        this._indicators.set(saved.indicators);
        this._configs.set(readConfigs(saved.configs));
      }
      if (this.loaded === uid) {
        this._appearance.set(readAppearance(saved?.appearance));
      }
      if (this.loaded === uid && isChartType(saved?.chartType)) {
        this._chartType.set(saved.chartType);
      }
      if (this.loaded === uid) {
        const indicatorIds = INDICATORS.map((indicator) => indicator.id);
        this._favoriteIndicators.set(knownFavorites(saved?.favoriteIndicators, indicatorIds));
        this._favoriteTools.set(knownFavorites(saved?.favoriteTools, STARRABLE_TOOLS));
      }
      if (this.loaded === uid) {
        const known = new Set(INDICATORS.map((indicator) => indicator.id));
        const sizes = readPaneSizes(saved?.paneSizes);
        this._paneSizes.set(
          Object.fromEntries(Object.entries(sizes).filter(([id]) => known.has(id))),
        );
      }
      if (this.loaded === uid) {
        const looks = readLooks(saved?.drawingStyles);
        this._drawingStyles.set(
          Object.fromEntries(Object.entries(looks).filter(([kind]) => LOOK_KINDS.has(kind))),
        );
      }
      if (this.loaded === uid) {
        this._drawingTemplates.set(onlyKinds(readTemplates(saved?.drawingTemplates)));
      }
      if (this.loaded === uid && typeof saved?.news === 'boolean') {
        this._news.set(saved.news);
      }
    } catch {
      // Defaults it is: the chart works without them.
    }
  }

  /** Keeps the indicators the user switched on (or off) for their next sessions. */
  saveIndicators(indicators: readonly string[]): Promise<void> {
    this._indicators.set(indicators);
    return this.save();
  }

  /** Keeps whether the chart shows the news. */
  saveNews(news: boolean): Promise<void> {
    this._news.set(news);
    return this.save();
  }

  /** Keeps how the user set up indicators, with the indicators on as they are. */
  saveConfigs(configs: Readonly<Record<string, IndicatorConfig>>): Promise<void> {
    this._configs.set(configs);
    return this.save();
  }

  /** Keeps the chart's look (candles, wicks, background, grid). */
  saveAppearance(appearance: ChartAppearance): Promise<void> {
    this._appearance.set(appearance);
    return this.save();
  }

  /** Keeps the chart type picked in Operar. */
  saveChartType(type: ChartType): Promise<void> {
    this._chartType.set(type);
    return this.save();
  }

  /** Keeps the indicators the user starred. */
  saveFavoriteIndicators(ids: readonly string[]): Promise<void> {
    this._favoriteIndicators.set(ids);
    return this.save();
  }

  /** Keeps the drawing tools the user starred. */
  saveFavoriteTools(tools: readonly Tool[]): Promise<void> {
    this._favoriteTools.set(tools);
    return this.save();
  }

  /** Keeps how tall the user left the indicator panes (after a separator drag). */
  savePaneSizes(sizes: PaneSizes): Promise<void> {
    this._paneSizes.set(sizes);
    return this.save();
  }

  /** Keeps how the user left each kind of drawing (after "Aceptar" in a drawing's settings). */
  saveDrawingStyles(looks: Readonly<Record<string, DrawingLook>>): Promise<void> {
    this._drawingStyles.set(
      Object.fromEntries(Object.entries(looks).filter(([kind]) => LOOK_KINDS.has(kind))),
    );
    return this.save();
  }

  /** Keeps the user's drawing templates (saved, renamed, removed or made default). */
  saveDrawingTemplates(
    templates: Readonly<Record<string, readonly DrawingTemplate[]>>,
  ): Promise<void> {
    this._drawingTemplates.set(onlyKinds(templates));
    return this.save();
  }

  private async save(): Promise<void> {
    const uid = this.auth.user()?.uid;
    if (!uid) {
      return;
    }
    try {
      await setDoc(this.ref(uid), {
        indicators: [...(this._indicators() ?? DEFAULT_INDICATORS)],
        news: this._news(),
        configs: { ...this._configs() },
        appearance: { ...this._appearance() },
        chartType: this._chartType(),
        favoriteIndicators: [...this._favoriteIndicators()],
        favoriteTools: [...this._favoriteTools()],
        paneSizes: { ...this._paneSizes() },
        drawingStyles: { ...this._drawingStyles() },
        drawingTemplates: { ...this._drawingTemplates() },
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Not saved: this session still shows them, the next one opens with the last saved.
    }
  }
}
