import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

/**
 * AES-256-GCM for broker tokens at rest, with a key derived (HKDF) from a server secret, so a
 * Firestore export or console view never shows a usable token. Output: base64 of iv|tag|data.
 */
function key(secret: string): Buffer {
  return Buffer.from(hkdfSync('sha256', secret, 'indab-broker-tokens', 'aes-256-gcm', 32));
}

export function encrypt(plain: string, secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(secret), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
}

export function decrypt(sealed: string, secret: string): string {
  const raw = Buffer.from(sealed, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key(secret), raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
}

/** The key that seals new values, and older keys that may still open values sealed before. */
export interface Keys {
  current: string;
  previous?: string[];
}

/**
 * Opens a value with the current key, or else with an older one. `stale` says it was sealed with
 * an older key, so the caller can seal it again with the current one.
 */
export function open(sealed: string, keys: Keys): { plain: string; stale: boolean } {
  try {
    return { plain: decrypt(sealed, keys.current), stale: false };
  } catch (error) {
    for (const previous of keys.previous ?? []) {
      if (!previous || previous === keys.current) continue;
      try {
        return { plain: decrypt(sealed, previous), stale: true };
      } catch {
        // Not this one either.
      }
    }
    throw error;
  }
}
