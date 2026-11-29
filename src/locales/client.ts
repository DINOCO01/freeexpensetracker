import en from './en';
import type { SupportedLocale } from './index';

export type { SupportedLocale };

const DEFAULT_LOCALE: SupportedLocale = 'en';

const LOCALE_DEFAULT_CURRENCIES: Record<SupportedLocale, string> = {
  en: 'USD',
  hi: 'INR',
  es: 'EUR',
  de: 'EUR',
  fr: 'EUR',
  pt: 'EUR',
  ja: 'JPY',
  ko: 'KRW'
};

const SUPPORTED_LOCALE_CODES = new Set<string>(['en', 'hi', 'es', 'de', 'fr', 'pt', 'ja', 'ko']);
const LOADED_DICTS: Partial<Record<SupportedLocale, typeof en>> = { en };

export function getLocale(locale?: string | null): SupportedLocale {
  if (!locale) return DEFAULT_LOCALE;
  const clean = locale.toLowerCase().split('-')[0].trim();
  if (SUPPORTED_LOCALE_CODES.has(clean)) {
    return clean as SupportedLocale;
  }
  return DEFAULT_LOCALE;
}

export function getLocaleDefaultCurrency(locale?: string | null): string {
  const loc = getLocale(locale);
  return LOCALE_DEFAULT_CURRENCIES[loc] || 'USD';
}

export async function ensureLocaleLoaded(locale?: string | null): Promise<void> {
  const loc = getLocale(locale);
  if (LOADED_DICTS[loc]) return;
  switch (loc) {
    case 'hi':
      LOADED_DICTS.hi = (await import('./hi')).default;
      break;
    case 'es':
      LOADED_DICTS.es = (await import('./es')).default;
      break;
    case 'de':
      LOADED_DICTS.de = (await import('./de')).default;
      break;
    case 'fr':
      LOADED_DICTS.fr = (await import('./fr')).default;
      break;
    case 'pt':
      LOADED_DICTS.pt = (await import('./pt')).default;
      break;
    case 'ja':
      LOADED_DICTS.ja = (await import('./ja')).default;
      break;
    case 'ko':
      LOADED_DICTS.ko = (await import('./ko')).default;
      break;
  }
}

function getNestedValue(obj: any, path: string): any {
  if (!obj || typeof obj !== 'object') return undefined;
  if (path in obj) return obj[path];
  const parts = path.split('.');
  let current = obj;
  for (const part of parts) {
    if (current === null || current === undefined || typeof current !== 'object') {
      return undefined;
    }
    current = current[part];
  }
  return current;
}

export function t(
  key: string,
  locale?: string | null,
  params?: Record<string, string | number>
): string {
  const activeLocale = getLocale(locale);
  const activeDict = LOADED_DICTS[activeLocale] || en;

  let value = getNestedValue(activeDict, key);
  if (value === undefined || value === null) {
    value = getNestedValue(en, key);
  }
  if (value === undefined || value === null) {
    return key;
  }

  let text = String(value);
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
    }
  }
  return text;
}

export function getLocalizedCategory(category: string, locale?: string | null): string {
  const translated = t(`categories.${category}`, locale);
  return translated !== `categories.${category}` ? translated : category;
}

const DEMO_TX_MAP: Record<string, string> = {
  'Apartment Rent': 'rent',
  'Weekly Supermarket Haul': 'groceries',
  'Electric & High-Speed Internet': 'utilities',
  'Car Gas & Metro Pass': 'transport',
  'Streaming Subscriptions & Dining Out': 'entertainment',
  'Emergency Fund Transfer': 'savings'
};

export function getLocalizedDemoTxName(name: string, locale?: string | null): string {
  const key = DEMO_TX_MAP[name];
  if (!key) return name;
  const translated = t(`demoTransactions.${key}`, locale);
  return translated !== `demoTransactions.${key}` ? translated : name;
}
