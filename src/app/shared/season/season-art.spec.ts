import { SEASON_KEYS } from '../../core/season/season';
import { en } from '../../core/i18n/messages/en';
import { es } from '../../core/i18n/messages/es';
import { pt } from '../../core/i18n/messages/pt';
import { SEASON_ART, garlandTile, loaderSvg, seasonArt } from './season-art';

describe('season art', () => {
  it('draws every season for the loader, the garland and the animation', () => {
    for (const key of SEASON_KEYS) {
      const art = SEASON_ART[key];
      expect(art.loader.length, key).toBeGreaterThan(0);
      expect(art.garland.length, key).toBeGreaterThan(0);
      expect(art.celebration.pieces.length, key).toBeGreaterThan(0);
      expect(loaderSvg(art)).toMatch(/^<svg viewBox="0 0 200 175"/);
      const tile = garlandTile(art);
      // Whole sags of wire, so the tiles meet.
      expect(tile.width % 60, key).toBe(0);
    }
  });

  it('combines a birthday with a holiday: the hat on the holiday, both garlands and pieces', () => {
    const art = seasonArt(['birthday', 'valentine']);
    const valentine = SEASON_ART.valentine;
    const birthday = SEASON_ART.birthday;
    expect(art.loader.slice(0, valentine.loader.length)).toEqual(valentine.loader);
    expect(art.loader.at(-1)?.piece).toBe(birthday.loader[0].piece);
    expect(art.garland).toContain(birthday.garland[0]);
    expect(art.garland).toContain(valentine.garland[0]);
    expect(art.celebration.pieces.length).toBe(
      birthday.celebration.pieces.length + valentine.celebration.pieces.length,
    );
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
