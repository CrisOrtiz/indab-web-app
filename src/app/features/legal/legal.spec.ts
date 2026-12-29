import { TestBed } from '@angular/core/testing';
import { I18n } from '../../core/i18n/i18n.service';
import { LEGAL_VERSION } from '../../core/legal/legal';
import { Legal } from './legal';
import { LEGAL_TEXTS, LegalDoc } from './legal-texts';

describe('LEGAL_TEXTS', () => {
  const languages = Object.keys(LEGAL_TEXTS) as (keyof typeof LEGAL_TEXTS)[];
  const shape = (doc: LegalDoc) =>
    doc.sections.map((s) => [!!s.text, s.points?.length ?? 0] as const);

  it('has the same texts, sections and points in every language', () => {
    expect(languages).toEqual(['es-419', 'en-US', 'pt-BR']);
    const [es, ...others] = languages.map((l) => LEGAL_TEXTS[l]);
    expect(es.docs.map((d) => d.id)).toEqual(['risk', 'terms', 'privacy']);
    for (const other of others) {
      expect(other.docs.map((d) => d.id)).toEqual(['risk', 'terms', 'privacy']);
      other.docs.forEach((doc, i) => expect(shape(doc)).toEqual(shape(es.docs[i])));
    }
  });

  it('shows the day of the current version as the last update', () => {
    expect(LEGAL_VERSION).toBe('2026-12-29');
    expect(LEGAL_TEXTS['es-419'].updated).toContain('29 de diciembre de 2026');
    expect(LEGAL_TEXTS['en-US'].updated).toContain('December 29, 2026');
    expect(LEGAL_TEXTS['pt-BR'].updated).toContain('29 de dezembro de 2026');
  });

  it('names the owner of the app in the terms, in every language (Cris, 2026-12-15)', () => {
    for (const l of languages) {
      const terms = LEGAL_TEXTS[l].docs.find((d) => d.id === 'terms');
      expect(JSON.stringify(terms)).toContain('Cristhian Edwin Ortiz Mercado');
      expect(JSON.stringify(terms)).toContain('INDAB Academy');
    }
  });

  it('asks consent for the INDAB Bot and names Bolivian law, in every language (Cris, 2026-12-29)', () => {
    const consent = {
      'es-419': 'das tu consentimiento para que INDAB abra, cambie y cierre operaciones',
      'en-US': 'you consent to INDAB opening, changing and closing trades',
      'pt-BR': 'você consente que o INDAB abra, altere e feche operações',
    } as const;
    for (const l of languages) {
      const terms = JSON.stringify(LEGAL_TEXTS[l].docs.find((d) => d.id === 'terms'));
      expect(terms).toContain('INDAB Bot');
      expect(terms).toContain(consent[l]);
      expect(terms).toMatch(/Bol[ií]via/);
      expect(JSON.stringify(LEGAL_TEXTS[l].docs[0])).not.toMatch(
        /nunca abre|never opens|nunca abre/,
      );
    }
  });

  it('says that nothing is financial advice and names where AI data goes', () => {
    const all = (l: keyof typeof LEGAL_TEXTS) => JSON.stringify(LEGAL_TEXTS[l]);
    expect(all('es-419')).toContain('No son asesoría financiera');
    for (const l of languages) {
      expect(all(l)).toContain('Gemini');
      expect(all(l)).toContain('Groq');
      expect(all(l)).toContain('cTrader');
    }
  });
});

describe('Legal', () => {
  const render = async () => {
    const fixture = TestBed.createComponent(Legal);
    await fixture.whenStable();
    return fixture;
  };

  it('shows the three texts in full', async () => {
    const el = (await render()).nativeElement as HTMLElement;
    expect(el.querySelector('h1')?.textContent).toBe('Términos y privacidad');
    expect([...el.querySelectorAll('article h2')].map((h) => h.textContent)).toEqual([
      'Aviso de riesgo',
      'Términos de uso',
      'Nota de privacidad',
    ]);
    expect(el.querySelector('details')).toBeNull();
    expect(el.querySelector('article#privacy')?.textContent).toContain('Santiago de Chile');
    expect(el.textContent).toContain('Última actualización: 29 de diciembre de 2026');
  });

  it('follows the chosen language', async () => {
    const fixture = await render();
    await TestBed.inject(I18n).use('pt-BR', false);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('h1')?.textContent).toBe('Termos e privacidade');
    expect(el.querySelector('article#risk h2')?.textContent).toBe('Aviso de risco');
  });
});
