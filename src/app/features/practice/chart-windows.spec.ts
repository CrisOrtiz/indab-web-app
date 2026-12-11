import { foldText, knownFavorites, matchesQuery, toggleFavorite } from './chart-windows';

describe('chart windows helpers', () => {
  it('searches without case or accents, every word somewhere', () => {
    expect(foldText(' Índice de FUERZA ')).toBe('indice de fuerza');
    expect(matchesQuery('', 'anything')).toBe(true);
    expect(matchesQuery('indice', 'Índice de fuerza relativa')).toBe(true);
    expect(matchesQuery('fibo canal', 'Canal de Fibonacci')).toBe(true);
    expect(matchesQuery('fibo gann', 'Canal de Fibonacci')).toBe(false);
    expect(matchesQuery('bb', 'Bandas de Bollinger', 'BB 20 2')).toBe(true);
  });

  it('stars at the end and unstars in place', () => {
    expect(toggleFavorite(['a', 'b'], 'c')).toEqual(['a', 'b', 'c']);
    expect(toggleFavorite(['a', 'b', 'c'], 'b')).toEqual(['a', 'c']);
  });

  it('keeps only known saved favourites, once each', () => {
    expect(knownFavorites(['x', 'a', 3, 'a', 'b'], ['a', 'b'])).toEqual(['a', 'b']);
    expect(knownFavorites('a', ['a'])).toEqual([]);
    expect(knownFavorites(undefined, ['a'])).toEqual([]);
  });
});
