import { SEASON_KEYS } from '../../core/season/season';
import { en } from '../../core/i18n/messages/en';
import { es } from '../../core/i18n/messages/es';
import { pt } from '../../core/i18n/messages/pt';
import { SEASON_ART, garlandTile, loaderSvg } from './season-art';

describe('season art', () => {
  it('draws every season for the loader, the garland and the animation', () => {
    for (const key of SEASON_KEYS) {
      const art = SEASON_ART[key];
      expect(art.loader.length, key).toBeGreaterThan(0);
      expect(art.garland.length, key).toBeGreaterThan(0);
      expect(art.celebration.pieces.length, key).toBeGreaterThan(0);
      expect(loaderSvg(key)).toMatch(/^<svg viewBox="0 0 200 175"/);
      const tile = garlandTile(key);
      // Whole sags of wire, so the tiles meet.
      expect(tile.width % 60, key).toBe(0);
    }
  });

  it('greets every season in the three languages', () => {
    for (const messages of [es, en, pt]) {
      for (const key of SEASON_KEYS) {
        expect(messages.season.greetings[key], key).toBeTruthy();
      }
      expect(messages.season.greetings.newYear(2027)).toContain('2027');
      expect(messages.season.greetings.birthday('Ana')).toContain('Ana');
    }
  });
});
