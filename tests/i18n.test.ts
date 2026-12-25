import { afterEach, describe, expect, it } from 'vitest';
import { addCatalog, pickLanguage, pseudo, setLanguage, t, tn } from '../src/i18n';

afterEach(() => setLanguage('en'));

describe('translations', () => {
  it('fall back to English and fill in placeholders', () => {
    expect(t('Commute #{n}', { n: 4 })).toBe('Commute #4');
    addCatalog('xx', { text: { 'Commute #{n}': 'Trajet nº {n}' } });
    setLanguage('xx');
    expect(t('Commute #{n}', { n: 4 })).toBe('Trajet nº 4');
    expect(t('Settings')).toBe('Settings');
  });

  it('use each language own plural forms', () => {
    expect([1, 2].map((n) => tn(n, '{n} commute', '{n} commutes'))).toEqual(['1 commute', '2 commutes']);
    addCatalog('pl', { text: {}, plural: { '{n} commutes': { one: '{n} przejazd', few: '{n} przejazdy', other: '{n} przejazdów' } } });
    setLanguage('pl');
    expect([1, 3, 5].map((n) => tn(n, '{n} commute', '{n} commutes'))).toEqual(['1 przejazd', '3 przejazdy', '5 przejazdów']);
  });

  it('pseudo text keeps placeholders, tags and entities', () => {
    const p = pseudo('Run score <b>{score}</b> &middot; done');
    expect(p).toContain('<b>{score}</b>');
    expect(p).toContain('&middot;');
    expect(p).not.toContain('done');
    // Padded for its letters only, not for its markup.
    expect(pseudo('<b class="long-name">Go</b>')).toMatch(/^\u27e6<b class="long-name">Gö<\/b>~\u27e7$/);
  });

  it('pick a language that exists', () => {
    addCatalog('nl', { text: {} });
    expect(pickLanguage('', ['fr-FR', 'nl-BE', 'en'])).toBe('nl');
    expect(pickLanguage('?lang=en', ['nl'])).toBe('en');
    expect(pickLanguage('?lang=pseudo', ['nl'])).toBe('pseudo');
    expect(pickLanguage('?lang=constructor', ['fr'])).toBe('en');
    // A regional catalog wins over the plain language, whatever the case.
    addCatalog('pt', { text: {} });
    addCatalog('pt-BR', { text: {} });
    expect(pickLanguage('', ['pt-br'])).toBe('pt-BR');
    expect(pickLanguage('', ['pt-PT'])).toBe('pt');
  });
});
