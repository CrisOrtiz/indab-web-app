import { describe, expect, it } from 'vitest';
import { newsActuals } from './news.js';

describe('news functions', () => {
  it('schedules the figures job where Cloud Scheduler has jobs', () => {
    const endpoint = (newsActuals as unknown as { __endpoint: { region: string[] } }).__endpoint;
    expect(endpoint.region).toEqual(['southamerica-east1']);
  });
});
