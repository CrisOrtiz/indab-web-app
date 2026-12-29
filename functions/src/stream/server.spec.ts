import { describe, expect, it } from 'vitest';
import { originAllowed } from './server.js';

describe('originAllowed', () => {
  it('lets only the live site (and listed extra origins) open the stream', () => {
    expect(originAllowed('https://indab-academy.web.app')).toBe(true);
    expect(originAllowed('https://evil.example')).toBe(false);
    expect(originAllowed(undefined)).toBe(false);
    expect(originAllowed('http://localhost:4200')).toBe(false);
    expect(originAllowed('http://localhost:4200', ['http://localhost:4200'])).toBe(true);
  });
});
