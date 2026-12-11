// Writes the git-ignored files the Functions emulator reads, so local runs and e2e tests use the
// pretend cTrader (functions/src/ctrader/fake.ts) and AI (functions/src/ai/providers.ts) and never need the real secrets.
// Existing files keep their values; only missing names are added.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const files = {
  'functions/.env.local': { CTRADER_FAKE: '1', AI_FAKE: '1' },
  'functions/.secret.local': {
    CTRADER_CLIENT_ID: 'fake-client',
    CTRADER_CLIENT_SECRET: 'fake-secret',
    BROKER_TOKEN_KEY: 'fake-token-key',
    GEMINI_API_KEY: 'fake-gemini-key',
    GROQ_API_KEY: 'fake-groq-key',
  },
};

for (const [path, values] of Object.entries(files)) {
  const text = existsSync(path) ? readFileSync(path, 'utf8') : '';
  const have = new Set(text.split(/\r?\n/).map((line) => line.split('=')[0].trim()));
  const missing = Object.entries(values).filter(([name]) => !have.has(name));
  if (!missing.length) continue;
  const prefix = text && !text.endsWith('\n') ? '\n' : '';
  writeFileSync(path, text + prefix + missing.map(([k, v]) => `${k}=${v}\n`).join(''));
}
