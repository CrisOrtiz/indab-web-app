// Writes the git-ignored files the Functions emulator reads, so local runs and e2e tests use the
// pretend cTrader (functions/src/ctrader/fake.ts) and never need the real secrets.
import { existsSync, writeFileSync } from 'node:fs';

const files = {
  'functions/.env.local': 'CTRADER_FAKE=1\n',
  'functions/.secret.local': 'CTRADER_CLIENT_ID=fake-client\nCTRADER_CLIENT_SECRET=fake-secret\n',
};

for (const [path, content] of Object.entries(files)) {
  if (!existsSync(path)) writeFileSync(path, content);
}
