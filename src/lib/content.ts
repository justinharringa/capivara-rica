import eventsJson from '$content/pt-BR/events.json';
import stringsJson from '$content/pt-BR/strings.json';
import { formatBRL, formatBRLWhole } from '$engine/money';

export interface EventText {
  title: string;
  body: string;
  capi: string;
  /** What the `savings` lines assume, above the choices. */
  savingsNote?: string;
  /** `savings`: one short line to compare the choices by, in whole reais. */
  choices: Record<string, { label: string; detail?: string; savings?: string; result?: string }>;
}

export const events = eventsJson as Record<string, EventText>;
type Dict = Record<string, string>;
export const strings = stringsJson as unknown as {
  app: Record<string, string> & {
    jobs: Dict;
    living: Dict;
    lifestyles: Dict;
    chapters: Dict;
    bfItems: Dict;
    wbFactors: Dict;
    hobbies: Dict;
  };
  log: Dict;
  help: Dict;
};

/** Vars that are plain numbers, not centavos. Everything else numeric is money. */
const NON_MONEY = new Set(['idade', 'chance', 'meses', 'anos', 'comprometido', 'guardando', 'minimo', 'start', 'capitulo', 'capitulos', 'aliquota', 'premio', 'bemEstar', 'taxa', 'pontos']);

/** Projections, shown without centavos. */
const WHOLE = new Set(['casaAno1', 'casaAno4', 'sextaAno1', 'sextaAno4', 'sextaJuros4']);

/** String vars that are keys into a strings.app table rather than literal text. */
const STRING_TABLES: Record<string, Dict> = {
  cargo: strings.app.jobs,
  onde: strings.app,
  item: strings.app.bfItems,
  hobby: strings.app.hobbies,
  titulo: strings.app.chapters,
  anterior: strings.app.chapters,
};

export function fmtVar(key: string, value: string | number): string {
  if (typeof value === 'string') {
    const table = STRING_TABLES[key];
    return table ? (table[value] ?? value) : value;
  }
  if (NON_MONEY.has(key)) return String(value);
  return WHOLE.has(key) ? formatBRLWhole(value) : formatBRL(value);
}

export function t(template: string, vars: Record<string, string | number> = {}): string {
  return template.replace(/\{(\w+)\}/g, (m, key: string) => (key in vars ? fmtVar(key, vars[key]!) : m));
}

/** A lunch question saved by an older build has no projections; its card keeps the plain boxes. */
export const hasSavings = (vars: Record<string, string | number>): boolean => 'sextaJuros4' in vars;

export const ui = (key: string): string => strings.app[key] ?? key;
/** The ℹ️ text for a stat tile or a standing-order control, or '' when there is none. */
export const help = (key: string): string => strings.help[key] ?? '';
