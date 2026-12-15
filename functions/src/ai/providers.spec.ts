import { describe, expect, it, vi } from 'vitest';
import {
  askChain,
  GeminiProvider,
  GroqProvider,
  ProviderError,
  temperatureFor,
  type AiProvider,
} from './providers.js';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('providers', () => {
  it('reads Gemini text and skips its thoughts', async () => {
    const fetchFn = vi.fn(async () =>
      json({
        candidates: [{ content: { parts: [{ text: 'hmm', thought: true }, { text: 'Hola' }] } }],
      }),
    );
    const gemini = new GeminiProvider('gemini-x', () => 'k', fetchFn as typeof fetch);
    expect(await gemini.answer('sys', 'user')).toBe('Hola');
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/models/gemini-x:generateContent');
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe('k');
  });

  it('reads Groq text', async () => {
    const fetchFn = vi.fn(async () => json({ choices: [{ message: { content: ' Olá ' } }] }));
    const groq = new GroqProvider('m', () => 'k', fetchFn as typeof fetch);
    expect(await groq.answer('sys', 'user')).toBe('Olá');
  });

  it('marks answers cut at the token limit', async () => {
    const gemini = new GeminiProvider('g', () => 'k', (async () =>
      json({
        candidates: [{ content: { parts: [{ text: 'Largo' }] }, finishReason: 'MAX_TOKENS' }],
      })) as typeof fetch);
    expect(await gemini.answer('s', 'u')).toBe('Largo …');
    const groq = new GroqProvider('m', () => 'k', (async () =>
      json({
        choices: [{ message: { content: 'Long' }, finish_reason: 'length' }],
      })) as typeof fetch);
    expect(await groq.answer('s', 'u')).toBe('Long …');
  });

  it('sends the answer schema, and asks again without it when the model refuses it', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(json({}, 400))
      .mockResolvedValueOnce(json({ candidates: [{ content: { parts: [{ text: '{}' }] } }] }));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const gemini = new GeminiProvider('gemini-3.8-flash', () => 'k', fetchFn as typeof fetch);
    expect(await gemini.answer('s', 'u', true, { type: 'object' })).toBe('{}');
    const bodies = fetchFn.mock.calls.map(
      (c) => JSON.parse((c as unknown as [string, RequestInit])[1].body as string).generationConfig,
    );
    expect(bodies[0]).toMatchObject({
      responseMimeType: 'application/json',
      responseJsonSchema: { type: 'object' },
    });
    expect(bodies[1].responseJsonSchema).toBeUndefined();
    // Gemini 3 keeps its default temperature (Google's advice).
    expect(bodies[0].temperature).toBeUndefined();
  });

  it('sends the chart picture first, at low resolution, and drops it if refused', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(json({}, 400))
      .mockResolvedValueOnce(json({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] }));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const gemini = new GeminiProvider('gemini-3.8-flash', () => 'k', fetchFn as typeof fetch);
    const image = { mimeType: 'image/jpeg' as const, data: 'AAAA' };
    expect(await gemini.answer('s', 'u', false, undefined, image)).toBe('ok');
    const bodies = fetchFn.mock.calls.map((c) =>
      JSON.parse((c as unknown as [string, RequestInit])[1].body as string),
    );
    expect(bodies[0].contents[0].parts).toEqual([
      { inlineData: { mimeType: 'image/jpeg', data: 'AAAA' } },
      { text: 'u' },
    ]);
    expect(bodies[0].generationConfig.mediaResolution).toBe('MEDIA_RESOLUTION_LOW');
    expect(bodies[1].contents[0].parts).toEqual([{ text: 'u' }]);
    expect(bodies[1].generationConfig.mediaResolution).toBeUndefined();
  });

  it('gives the picture only to Groq models that can see it', async () => {
    const answer = json({ choices: [{ message: { content: 'ok' } }] });
    const fetchFn = vi.fn().mockImplementation(async () => answer.clone());
    const image = { mimeType: 'image/png' as const, data: 'AAAA' };
    await new GroqProvider('qwen/qwen3.8-27b', () => 'k', fetchFn as typeof fetch).answer(
      's',
      'u',
      true,
      undefined,
      image,
    );
    await new GroqProvider('openai/gpt-oss-120b', () => 'k', fetchFn as typeof fetch).answer(
      's',
      'u',
      true,
      undefined,
      image,
    );
    const users = fetchFn.mock.calls.map(
      (c) => JSON.parse((c as unknown as [string, RequestInit])[1].body as string).messages[1],
    );
    expect(users[0].content).toEqual([
      { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } },
      { type: 'text', text: 'u' },
    ]);
    expect(users[1].content).toBe('u');
  });

  it('uses a low temperature for JSON answers on the other models', () => {
    expect(temperatureFor('gemini-3.8-flash', true)).toBeUndefined();
    expect(temperatureFor('gemini-2.5-flash', true)).toBe(0.2);
    expect(temperatureFor('openai/gpt-oss-120b', true)).toBe(0.2);
    expect(temperatureFor('openai/gpt-oss-120b', false)).toBe(0.4);
  });

  it('throws with the status when the limit is reached', async () => {
    const gemini = new GeminiProvider('g', () => 'k', (async () => json({}, 429)) as typeof fetch);
    await expect(gemini.answer('s', 'u')).rejects.toMatchObject({ status: 429 });
  });

  it('moves down the chain until one answers', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const failing: AiProvider = {
      name: 'a',
      answer: async () => {
        throw new ProviderError('limit', 429);
      },
    };
    const working: AiProvider = { name: 'b', answer: async () => 'ok' };
    expect(await askChain([failing, working], 's', 'u')).toEqual({ text: 'ok', provider: 'b' });
    expect(await askChain([failing], 's', 'u')).toBeNull();
  });
});
