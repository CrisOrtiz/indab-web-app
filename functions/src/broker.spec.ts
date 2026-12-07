import { describe, expect, it } from 'vitest';
import { brokerDailySync, brokerSync } from './broker.js';
import { REGION } from './options.js';

/** Where Cloud Scheduler can keep jobs in South America (Santiago has none). */
const SCHEDULER_LOCATIONS = ['southamerica-east1'];

describe('broker functions', () => {
  it('schedules the daily sync where Cloud Scheduler has jobs', () => {
    const endpoint = (brokerDailySync as unknown as { __endpoint: { region: string[] } })
      .__endpoint;
    expect(SCHEDULER_LOCATIONS).toContain(endpoint.region[0]);
  });

  it('answers callables next to Firestore', () => {
    const endpoint = (brokerSync as unknown as { __endpoint: { region: string[] } }).__endpoint;
    expect(endpoint.region).toEqual([REGION]);
  });
});
