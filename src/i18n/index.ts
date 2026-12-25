/**
 * Translations keyed by the English text, so a missing one simply shows in English.
 *
 * To add a language: create `src/i18n/<code>.ts` exporting a Catalog, list it in CATALOGS, and open the game with
 * `?lang=<code>` to check it. `?lang=pseudo` shows accented, longer text: whatever stays plain is not translatable
 * yet, and whatever overflows will overflow in German too.
 */
export interface Catalog {
  /** English text to translation. Placeholders such as {score} and any tags must be kept. */
  text: Record<string, string>;
  /** For counted things: the English "other" form to the forms this language needs. */
  plural?: Record<string, Partial<Record<Intl.LDMLPluralRule, string>>>;
}

type Vars = Record<string, string | number>;

const CATALOGS: Record<string, Catalog> = {
  en: { text: {} },
};

let lang = 'en';

const ACCENTS: Record<string, string> = { a: 'á', e: 'ë', i: 'ï', o: 'ö', u: 'ü', c: 'ç', n: 'ñ', y: 'ý', A: 'Å', E: 'É', I: 'Î', O: 'Ø', U: 'Û' };

/** Accents letters and pads by about a third, leaving placeholders, tags and entities alone. */
export function pseudo(text: string): string {
  let letters = 0;
  const body = text.replace(/(\{\w+\}|<[^>]+>|&[#\w]+;)|([A-Za-z])/g, (whole, skip: string | undefined) => {
    if (skip) return whole;
    letters++;
    return ACCENTS[whole] ?? whole;
  });
  const extra = '~'.repeat(Math.ceil(letters * 0.4));
  // In short pieces, because longer text means more words as well as longer ones.
  return `\u27e6${body}${extra.replace(/(.{4})(?=.)/g, '$1 ')}\u27e7`;
}

function fill(text: string, vars: Vars): string {
  return text.replace(/\{(\w+)\}/g, (whole, key: string) => (key in vars ? String(vars[key]) : whole));
}

export function t(text: string, vars: Vars = {}): string {
  return fill(lang === 'pseudo' ? pseudo(text) : (CATALOGS[lang]?.text[text] ?? text), vars);
}

/** Counted text: `tn(2, '{n} commute', '{n} commutes')`. */
export function tn(n: number, one: string, other: string): string {
  const vars = { n };
  if (lang === 'pseudo') return fill(pseudo(n === 1 ? one : other), vars);
  const forms = CATALOGS[lang]?.plural?.[other];
  const translated = forms?.[new Intl.PluralRules(lang).select(n)] ?? forms?.other;
  return fill(translated ?? (n === 1 ? one : other), vars);
}

/** The language to use: one asked for in the address, else the first of the device's languages there is a catalog for. */
export function pickLanguage(search: string, preferred: readonly string[]): string {
  const find = (tag: string): string | undefined => Object.keys(CATALOGS).find((code) => code.toLowerCase() === tag.toLowerCase());
  const asked = new URLSearchParams(search).get('lang') ?? '';
  if (asked === 'pseudo') return asked;
  const exact = find(asked);
  if (exact) return exact;
  for (const tag of preferred) {
    // A regional catalog (pt-BR) before the plain language (pt).
    const code = find(tag) ?? find(tag.split('-')[0] ?? '');
    if (code) return code;
  }
  return 'en';
}

export function setLanguage(code: string): void {
  lang = code;
  if (typeof document !== 'undefined') document.documentElement.lang = code === 'pseudo' ? 'en' : code;
}

/** For tests: add a catalog. */
export function addCatalog(code: string, catalog: Catalog): void {
  CATALOGS[code] = catalog;
}
