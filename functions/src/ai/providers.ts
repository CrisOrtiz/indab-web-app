type Fetch = typeof fetch;

/** A picture of the chart sent with a question (base64, without the "data:" prefix). */
export interface ChartImage {
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  data: string;
}

/** A model that answers a system instruction plus one message. */
export interface AiProvider {
  /** "gemini:<model>" or "groq:<model>", returned to the page and logged. */
  readonly name: string;
  /**
   * `json`: the reply must be one JSON object (the chart's answers, a source's digest);
   * `schema`: the JSON schema it must follow, where the model can be held to one;
   * `image`: a picture of the chart, for the models that can see one (the others ignore it).
   */
  answer(
    system: string,
    user: string,
    json?: boolean,
    schema?: object,
    image?: ChartImage,
  ): Promise<string>;
}

/** Gemini 3 and later, which keep their own sampling defaults. */
const GEMINI_3 = /^gemini-[3-9]/;

/**
 * Sampling temperature for a model, or undefined to leave its default. Google asks to keep
 * Gemini 3's default (lower values can loop or answer worse), so those get none; the others get
 * a low one for JSON answers, which must keep exact prices and times (Cris, 2026-12-15).
 */
export function temperatureFor(model: string, json: boolean): number | undefined {
  if (GEMINI_3.test(model)) return undefined;
  return json ? 0.2 : 0.4;
}

/**
 * A provider that could not answer: `retry` says the next one in the chain should try (limit
 * reached, model retired, server error); a bad key or request stops nothing either, since the
 * next provider has its own key.
 */
export class ProviderError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/**
 * Longest answer, in tokens. Gemini's newer models count their thinking in it too, so it leaves
 * plenty of room past the ~300 words asked for (2048 cut answers short, Cris 2026-12-11).
 */
const MAX_OUTPUT_TOKENS = 8192;
const TIMEOUT_MS = 25_000;

interface GeminiResponse {
  candidates?: {
    content?: { parts?: { text?: string; thought?: boolean }[] };
    finishReason?: string;
  }[];
}

/** An answer the model stopped at its token limit ends with "…", so it doesn't look whole. */
const cut = (text: string, stopped: boolean) => (stopped ? `${text} …` : text);

/**
 * Google's Gemini API (generativelanguage.googleapis.com) with a key from Google AI Studio. The
 * key's project has no billing, so it stays on the free tier: past its daily limit the API
 * answers 429 instead of charging.
 */
export class GeminiProvider implements AiProvider {
  readonly name: string;

  constructor(
    private readonly model: string,
    private readonly key: () => string,
    private readonly fetchFn: Fetch = fetch,
  ) {
    this.name = `gemini:${model}`;
  }

  async answer(
    system: string,
    user: string,
    json = false,
    schema?: object,
    image?: ChartImage,
  ): Promise<string> {
    let res = await this.request(system, user, json, json ? schema : undefined, image);
    // A model that refuses the schema still answers JSON without it.
    if (res.status === 400 && json && schema) {
      console.warn('chart AI schema refused', this.name);
      res = await this.request(system, user, json, undefined, image);
    }
    // One that refuses the picture still answers from the data.
    if (res.status === 400 && image) {
      console.warn('chart AI image refused', this.name);
      res = await this.request(system, user, json, json ? schema : undefined);
    }
    if (!res.ok) throw new ProviderError(`${this.name} answered ${res.status}`, res.status);
    const body = (await res.json()) as GeminiResponse;
    const candidate = body.candidates?.[0];
    const text = (candidate?.content?.parts ?? [])
      .filter((part) => !part.thought && part.text)
      .map((part) => part.text)
      .join('')
      .trim();
    if (!text) throw new ProviderError(`${this.name} gave no text`, 502);
    return cut(text, candidate?.finishReason === 'MAX_TOKENS');
  }

  private request(
    system: string,
    user: string,
    json: boolean,
    schema?: object,
    image?: ChartImage,
  ) {
    const temperature = temperatureFor(this.model, json);
    // The picture goes first (Google's advice for one image).
    const picture = image ? [{ inlineData: { mimeType: image.mimeType, data: image.data } }] : [];
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.model}:generateContent`;
    return this.fetchFn(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': this.key() },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [...picture, { text: user }] }],
        generationConfig: {
          // Low resolution: 280 tokens a picture on Gemini 3 instead of 1120, enough to see the
          // chart's shapes (Cris, 2026-12-15: spend as little as possible).
          ...(image ? { mediaResolution: 'MEDIA_RESOLUTION_LOW' } : {}),
          ...(temperature === undefined ? {} : { temperature }),
          maxOutputTokens: MAX_OUTPUT_TOKENS,
          ...(json ? { responseMimeType: 'application/json' } : {}),
          ...(schema ? { responseJsonSchema: schema } : {}),
        },
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  }
}

interface ChatResponse {
  choices?: { message?: { content?: string }; finish_reason?: string }[];
}

/** Groq's OpenAI-compatible API (free plan), the backup when Gemini is at its limit. */
export class GroqProvider implements AiProvider {
  readonly name: string;

  constructor(
    private readonly model: string,
    private readonly key: () => string,
    private readonly fetchFn: Fetch = fetch,
  ) {
    this.name = `groq:${model}`;
  }

  async answer(
    system: string,
    user: string,
    json = false,
    _schema?: object,
    image?: ChartImage,
  ): Promise<string> {
    // Only Groq's vision models take the picture; the rest answer from the data alone.
    const content =
      image && GROQ_VISION.has(this.model)
        ? [
            {
              type: 'image_url',
              image_url: { url: `data:${image.mimeType};base64,${image.data}` },
            },
            { type: 'text', text: user },
          ]
        : user;
    const res = await this.fetchFn('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.key()}` },
      body: JSON.stringify({
        model: this.model,
        temperature: temperatureFor(this.model, json),
        max_completion_tokens: MAX_OUTPUT_TOKENS,
        ...(json ? { response_format: { type: 'json_object' } } : {}),
        messages: [
          { role: 'system', content: system },
          { role: 'user', content },
        ],
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new ProviderError(`${this.name} answered ${res.status}`, res.status);
    const body = (await res.json()) as ChatResponse;
    const text = body.choices?.[0]?.message?.content?.trim();
    if (!text) throw new ProviderError(`${this.name} gave no text`, 502);
    return cut(text, body.choices?.[0]?.finish_reason === 'length');
  }
}

/**
 * Asks each provider in turn until one answers: Gemini's models first, then Groq's. Returns
 * null when none could (all at their limits or down).
 */
export async function askChain(
  providers: readonly AiProvider[],
  system: string,
  user: string,
  json = false,
  schema?: object,
  image?: ChartImage,
): Promise<{ text: string; provider: string } | null> {
  for (const provider of providers) {
    try {
      return {
        text: await provider.answer(system, user, json, schema, image),
        provider: provider.name,
      };
    } catch (error) {
      console.warn('chart AI provider failed', provider.name, String(error));
    }
  }
  return null;
}

/**
 * Free-tier models, best first. Model ids change often: when Google or Groq retire one it
 * answers 404 and the next is tried, so update this list when the logs show that.
 */
export const GEMINI_MODELS = ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-2.5-flash'];
export const GROQ_MODELS = [
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
  // Groq previews, free (Cris, 2026-12-15): Groq can retire them without notice.
  'qwen/qwen3.8-27b',
  'minimaxai/minimax-m2.7',
];
/** Groq models that can see a picture of the chart. */
const GROQ_VISION: ReadonlySet<string> = new Set(['qwen/qwen3.8-27b']);

/**
 * The pretend model of the emulator and e2e tests: repeats what it was asked, then a list as long
 * as a real answer, so the card's scrolling is tested too.
 */
export class FakeProvider implements AiProvider {
  readonly name = 'fake';

  async answer(system: string, user: string, json = false): Promise<string> {
    const task = user.split('\n')[0];
    const points = Array.from({ length: 12 }, (_, i) => `- Point ${i + 1} of the fake answer.`);
    const text = [`**Fake AI answer.** ${task.slice(0, 160)}`, ...points, 'Fake answer end.'];
    if (!json) return text.join('\n');
    if (system.includes('strategy document')) {
      return JSON.stringify({
        summary: 'Fake summary of the strategy.',
        rules: [
          { text: 'Fake rule one.', page: 1 },
          { text: 'Fake rule two.', page: null },
        ],
      });
    }
    // A level at the range's last close, the first drawing reviewed, a two-rule checklist.
    const last = /unix seconds \(first and last of the range\): (\d+) and (\d+)/.exec(user);
    const close = /Open [\d.]+, close ([\d.]+)/.exec(user);
    const drawing = /- #(\d+) /.exec(user);
    const hasSources = user.includes('[1] "');
    return JSON.stringify({
      text: `${text.join('\n')}${hasSources ? ' [1]' : ''}`,
      review: drawing
        ? [{ id: Number(drawing[1]), status: 'warn', note: 'Fake review note.', fix: null }]
        : [],
      checklist: task.includes('meets the student')
        ? [
            { status: 'ok', rule: 'Fake rule met', cites: hasSources ? ['1'] : [] },
            { status: 'bad', rule: 'Fake rule not met', cites: [] },
          ]
        : [],
      verdict: 'Fake verdict.',
      draw:
        last && close
          ? [
              {
                kind: 'hray',
                label: 'Fake level',
                points: [{ time: Number(last[1]), price: Number(close[1]) }],
                stop: null,
              },
            ]
          : [],
    });
  }
}
