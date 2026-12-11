import { describe, expect, it, vi } from 'vitest';
import {
  askChain,
  GeminiProvider,
  GroqProvider,
  ProviderError,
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
