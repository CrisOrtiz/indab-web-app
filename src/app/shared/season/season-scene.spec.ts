import { SEASON_KEYS } from '../../core/season/season';
import { CELEBRATION_MS } from './season-celebration';
import { SEASON_ART, pieceColors } from './season-art';
import { SCENES, SCENE_SECONDS } from './season-scene';

describe('season scenes', () => {
  it('give every date a scene whose big piece exists', () => {
    for (const key of SEASON_KEYS) {
      const scene = SCENES[key];
      expect(scene, key).toBeTruthy();
      if (scene.piece !== undefined) {
        expect(SEASON_ART[key].celebration.pieces[scene.piece], key).toBeTruthy();
      }
    }
  });

  it('wave each civic date’s own flag', () => {
    for (const key of SEASON_KEYS.filter((k) => SCENES[k].kind === 'flag')) {
      const piece = SEASON_ART[key].celebration.pieces[SCENES[key].piece ?? 0];
      expect(piece, key).toContain('V46');
    }
  });

  it('last as long as the celebration stays on screen', () => {
    expect(SCENE_SECONDS * 1000).toBe(CELEBRATION_MS);
  });

  it('take the bright colors of the pieces for fireworks and bulbs', () => {
    expect(pieceColors(SEASON_ART.bolivia.celebration.pieces)).toEqual([
      '#d52b1e',
      '#f9e300',
      '#007934',
    ]);
    expect(pieceColors(['<rect fill="#fff"/><rect fill="#666"/>'])).toEqual([]);
  });
});
