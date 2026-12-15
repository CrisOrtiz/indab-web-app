import { describe, expect, it } from 'vitest';
import { priceAlertsCheck } from './trading.js';
import { newsDue } from './news.js';

describe('news functions', () => {
  it('fills the figures every 15 minutes of US release hours, from the every-minute job', () => {
    // 2026-12-15 is a Tuesday; New York is UTC-5 in December.
    expect(newsDue(Date.parse('2026-12-15T13:00:00Z'))).toBe(true); // 8:00
    expect(newsDue(Date.parse('2026-12-15T20:45:00Z'))).toBe(true); // 15:45
    expect(newsDue(Date.parse('2026-12-15T13:01:00Z'))).toBe(false);
    expect(newsDue(Date.parse('2026-12-15T12:45:00Z'))).toBe(false); // 7:45
    expect(newsDue(Date.parse('2026-12-15T21:00:00Z'))).toBe(false); // 16:00
    expect(newsDue(Date.parse('2026-12-19T15:00:00Z'))).toBe(false); // Saturday
  });

  it('schedules that job where Cloud Scheduler has jobs', () => {
    const endpoint = (priceAlertsCheck as unknown as { __endpoint: { region: string[] } })
      .__endpoint;
    expect(endpoint.region).toEqual(['southamerica-east1']);
  });
});
