type Fetch = typeof fetch;

/** A model that answers a system instruction plus one message. */
export interface AiProvider {
  /** "gemini:<model>" or "groq:<model>", returned to the page and logged. */
  readonly name: string;
  answer(system: string, user: string): Promise<string>;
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

/** Longest answer, in tokens (Gemini counts its thinking in it too). */
const MAX_OUTPUT_TOKENS = 2048;
const TIMEOUT_MS = 25_000;

interface GeminiResponse {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[];
}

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

  async answer(system: string, user: string): Promise<string> {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.model}:generateContent`;
    const res = await this.fetchFn(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': this.key() },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: { temperature: 0.4, maxOutputTokens: MAX_OUTPUT_TOKENS },
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new ProviderError(`${this.name} answered ${res.status}`, res.status);
    const body = (await res.json()) as GeminiResponse;
    const text = (body.candidates?.[0]?.content?.parts ?? [])
      .filter((part) => !part.thought && part.text)
      .map((part) => part.text)
      .join('')
      .trim();
    if (!text) throw new ProviderError(`${this.name} gave no text`, 502);
    return text;
  }
}

interface ChatResponse {
  choices?: { message?: { content?: string } }[];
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

  async answer(system: string, user: string): Promise<string> {
    const res = await this.fetchFn('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.key()}` },
      body: JSON.stringify({
        model: this.model,
        temperature: 0.4,
        max_completion_tokens: MAX_OUTPUT_TOKENS,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new ProviderError(`${this.name} answered ${res.status}`, res.status);
    const body = (await res.json()) as ChatResponse;
    const text = body.choices?.[0]?.message?.content?.trim();
    if (!text) throw new ProviderError(`${this.name} gave no text`, 502);
    return text;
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
): Promise<{ text: string; provider: string } | null> {
  for (const provider of providers) {
    try {
      return { text: await provider.answer(system, user), provider: provider.name };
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
export const GROQ_MODELS = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b'];

/** The pretend model of the emulator and e2e tests: repeats what it was asked. */
export class FakeProvider implements AiProvider {
  readonly name = 'fake';

  async answer(_system: string, user: string): Promise<string> {
    const task = user.split('\n')[0];
    return `**Fake AI answer.** ${task.slice(0, 160)}`;
  }
}
