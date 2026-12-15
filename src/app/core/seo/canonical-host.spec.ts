import { ALIAS_HOST, canonicalUrl } from './canonical-host';

const at = (hostname: string, pathname = '/', search = '', hash = '') => ({
  hostname,
  pathname,
  search,
  hash,
});

describe('canonicalUrl', () => {
  it('moves the firebaseapp.com alias to web.app, keeping path, query and hash', () => {
    expect(canonicalUrl(at(ALIAS_HOST, '/academy/trade/broker', '?code=x&state=y', '#top'))).toBe(
      'https://indab-academy.web.app/academy/trade/broker?code=x&state=y#top',
    );
  });

  it('leaves web.app, previews and localhost alone', () => {
    expect(canonicalUrl(at('indab-academy.web.app', '/academy/trade'))).toBeNull();
    expect(canonicalUrl(at('indab-academy--pr1-abc.web.app'))).toBeNull();
    expect(canonicalUrl(at('localhost', '/academy/trade/broker'))).toBeNull();
  });
});
